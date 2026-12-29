import type { ProjectionModel } from '@/services/projectionData';
export type DisplayData = ProjectionModel & {
  extras: { c: ProjectionModel['comps'][number]; slot: string; label: string }[];
};
export function createDisplay(
  host: HTMLElement,
  onCompetition: (id: string | undefined) => void,
): {
  update(data: DisplayData, failed: boolean): void;
  connection(message: string): void;
  destroy(): void;
};
