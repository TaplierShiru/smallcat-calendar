export interface LayoutInterval {
  id: string;
  start: number;
  end: number;
}

export interface PositionedInterval {
  id: string;
  /** Zero-based column inside its overlap cluster. */
  column: number;
  /** Total columns in the overlap cluster. */
  columns: number;
}

const MIN_DURATION = 15;

/**
 * Group overlapping intervals and assign side-by-side columns, similar to how
 * Google Calendar lays out concurrent events in the week/day grid.
 */
export function layoutIntervals(intervals: LayoutInterval[]): PositionedInterval[] {
  const sorted = intervals
    .map((interval) => ({
      ...interval,
      end: Math.max(interval.end, interval.start + MIN_DURATION),
    }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const positioned: PositionedInterval[] = [];
  let cluster: LayoutInterval[] = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) {
      return;
    }

    const columnEnds: number[] = [];
    const assignments = cluster.map(({ id, start, end }) => {
      let column = columnEnds.findIndex((columnEnd) => columnEnd <= start);

      if (column === -1) {
        column = columnEnds.length;
        columnEnds.push(end);
      } else {
        columnEnds[column] = end;
      }

      return { id, column };
    });

    for (const assignment of assignments) {
      positioned.push({ ...assignment, columns: columnEnds.length });
    }

    cluster = [];
    clusterEnd = -1;
  };

  for (const interval of sorted) {
    if (cluster.length > 0 && interval.start >= clusterEnd) {
      flushCluster();
    }

    cluster.push(interval);
    clusterEnd = Math.max(clusterEnd, interval.end);
  }

  flushCluster();

  return positioned;
}
