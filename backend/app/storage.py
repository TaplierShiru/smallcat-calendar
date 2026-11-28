from collections.abc import Iterator
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path
from typing import BinaryIO, Protocol

import boto3
from botocore.exceptions import ClientError

from app.config import settings


class StorageError(Exception):
    pass


class FileTooLargeError(StorageError):
    def __init__(self, max_bytes: int) -> None:
        if max_bytes >= 1024 * 1024:
            limit = f"{max_bytes / (1024 * 1024):g} MB"
        elif max_bytes >= 1024:
            limit = f"{max_bytes / 1024:g} KB"
        else:
            limit = f"{max_bytes} bytes"
        super().__init__(f"File exceeds the {limit} limit")
        self.max_bytes = max_bytes


class StorageObjectNotFoundError(StorageError):
    pass


class FileStorage(Protocol):
    """Minimal storage contract for local disk and S3-compatible object stores."""

    def save(self, key: str, source: BinaryIO) -> int: ...

    def open(self, key: str) -> BinaryIO: ...

    def delete(self, key: str) -> None: ...

    def list_objects(self) -> Iterator[tuple[str, datetime]]: ...


class LocalFileStorage:
    def __init__(self, root: Path, max_bytes: int) -> None:
        self.root = root
        self.max_bytes = max_bytes
        self.root.mkdir(parents=True, exist_ok=True)

    def save(self, key: str, source: BinaryIO) -> int:
        destination = self._resolve(key)
        destination.parent.mkdir(parents=True, exist_ok=True)
        total = 0

        try:
            with destination.open("wb") as output:
                while chunk := source.read(1024 * 1024):
                    total += len(chunk)
                    if total > self.max_bytes:
                        raise FileTooLargeError(self.max_bytes)
                    output.write(chunk)
        except Exception:
            destination.unlink(missing_ok=True)
            raise

        return total

    def open(self, key: str) -> BinaryIO:
        path = self._resolve(key)
        if not path.is_file():
            raise StorageObjectNotFoundError(key)
        return path.open("rb")

    def delete(self, key: str) -> None:
        self._resolve(key).unlink(missing_ok=True)

    def list_objects(self) -> Iterator[tuple[str, datetime]]:
        for path in sorted(self.root.rglob("*")):
            if path.is_file():
                yield (
                    path.relative_to(self.root).as_posix(),
                    datetime.fromtimestamp(path.stat().st_mtime, UTC),
                )

    def _resolve(self, key: str) -> Path:
        root = self.root.resolve()
        path = (root / key).resolve()

        if not path.is_relative_to(root):
            raise StorageError("Invalid storage key")

        return path


class S3FileStorage:
    """S3-compatible storage: AWS S3, MinIO, or GCS's S3 interoperability endpoint."""

    def __init__(
        self,
        bucket: str,
        max_bytes: int,
        prefix: str = "",
        **client_kwargs: str,
    ) -> None:
        self.bucket = bucket
        self.max_bytes = max_bytes
        self.prefix = prefix.strip("/")
        self.client = boto3.client("s3", **client_kwargs)

    def save(self, key: str, source: BinaryIO) -> int:
        # shortcut: buffers the upload in memory; use multipart upload for large limits.
        data = source.read(self.max_bytes + 1)
        if len(data) > self.max_bytes:
            raise FileTooLargeError(self.max_bytes)

        self.client.put_object(
            Bucket=self.bucket,
            Key=self._key(key),
            Body=data,
        )
        return len(data)

    def open(self, key: str) -> BinaryIO:
        try:
            response = self.client.get_object(
                Bucket=self.bucket,
                Key=self._key(key),
            )
        except ClientError as error:
            code = str(error.response.get("Error", {}).get("Code", ""))
            if code in {"NoSuchKey", "404", "NotFound"}:
                raise StorageObjectNotFoundError(key) from error
            raise

        return response["Body"]

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=self._key(key))

    def list_objects(self) -> Iterator[tuple[str, datetime]]:
        prefix = f"{self.prefix}/" if self.prefix else ""
        paginator = self.client.get_paginator("list_objects_v2")

        for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix):
            for item in page.get("Contents", []):
                key = item["Key"]
                if prefix:
                    key = key[len(prefix) :]
                yield key, item["LastModified"]

    def _key(self, key: str) -> str:
        return f"{self.prefix}/{key}" if self.prefix else key


@lru_cache
def get_storage() -> FileStorage:
    if settings.storage_backend == "s3":
        if not settings.s3_bucket:
            raise StorageError("CALENDAR_S3_BUCKET is required for the s3 storage backend")

        client_kwargs: dict[str, str] = {}
        if settings.s3_region:
            client_kwargs["region_name"] = settings.s3_region
        if settings.s3_endpoint_url:
            client_kwargs["endpoint_url"] = settings.s3_endpoint_url
        if settings.s3_access_key_id:
            client_kwargs["aws_access_key_id"] = settings.s3_access_key_id
        if settings.s3_secret_access_key:
            client_kwargs["aws_secret_access_key"] = settings.s3_secret_access_key

        return S3FileStorage(
            settings.s3_bucket,
            settings.max_upload_bytes,
            settings.s3_prefix,
            **client_kwargs,
        )

    return LocalFileStorage(settings.storage_dir, settings.max_upload_bytes)
