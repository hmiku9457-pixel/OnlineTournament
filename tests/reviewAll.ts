import * as runtime from '@/services/mockRuntime';
export function reviewAll(t: Parameters<typeof runtime.approveMockProgress>[0], api = runtime) {
  for (const m of api.getMockApprovalReviewMatches(t)) {
    if (api.getMockStoredResult(m.id)?.reviewConfirmed) continue;
    const result = api.confirmMockApprovalReviewMatch(t, m.id);
    if (result?.advanced) return result.advanced;
  }
  return api.approveMockProgress(t);
}
