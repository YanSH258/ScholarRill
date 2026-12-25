// Planned extension contracts. No runtime registrations in v0.1.
export interface Evidence { attachmentKey: string; pageIndex: number; quote: string }
export interface Finding { field: string; text: string; evidence: Evidence[] }
export interface Paper { title: string; doi?: string; source: string; sourceID: string }
export interface ReadingExtensions {
  closeRead(pages: Evidence[], signal: AbortSignal): Promise<Finding[]>;
  mindMap(findings: Finding[]): string;
}
export interface DiscoverySource {
  search(query: string, cursor?: string): Promise<{papers: Paper[]; next?: string}>;
  links(id: string, relation: 'references' | 'citations'): Promise<Paper[]>;
}
export interface Tracker {
  refresh(ruleID: string, since: string, signal: AbortSignal): Promise<Paper[]>;
}
