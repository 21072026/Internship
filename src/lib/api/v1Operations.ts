// The name and the group of every public operation (#4320). A client generator
// turns `operationId` into a method name, so an id is part of the contract: never
// rename one. e2e/api-v1-operations.unit.spec.ts fails on an operation
// without an entry and on an entry without an operation.
export const V1_OPERATIONS: Readonly<Record<string, { id: string; tag: string }>> = {
  'GET /me': { id: 'getMe', tag: 'Key' },
  'GET /candidates': { id: 'listCandidates', tag: 'Candidates' },
  'POST /candidates': { id: 'createCandidate', tag: 'Candidates' },
  'GET /candidates/{id}': { id: 'getCandidate', tag: 'Candidates' },
  'PATCH /candidates/{id}': { id: 'updateCandidate', tag: 'Candidates' },
  'POST /imports/candidates': { id: 'importCandidates', tag: 'Candidates' },
  'GET /imports/{id}': { id: 'getImport', tag: 'Candidates' },
  'GET /relationships': { id: 'listRelationships', tag: 'Relationships' },
  'GET /relationships/{id}': { id: 'getRelationship', tag: 'Relationships' },
  'PATCH /relationships/{id}/stage': { id: 'moveRelationshipStage', tag: 'Relationships' },
  'GET /interactions': { id: 'listInteractions', tag: 'Interactions' },
  'POST /interactions': { id: 'createInteraction', tag: 'Interactions' },
  'GET /interactions/{id}': { id: 'getInteraction', tag: 'Interactions' },
  'GET /meetings': { id: 'listMeetings', tag: 'Meetings' },
  'GET /meetings/{id}': { id: 'getMeeting', tag: 'Meetings' },
  'GET /companies': { id: 'listCompanies', tag: 'Companies' },
  'GET /companies/{id}': { id: 'getCompany', tag: 'Companies' },
  'GET /requisitions': { id: 'listRequisitions', tag: 'Hiring' },
  'GET /requisitions/{id}': { id: 'getRequisition', tag: 'Hiring' },
  'GET /offers': { id: 'listOffers', tag: 'Hiring' },
  'GET /offers/{id}': { id: 'getOffer', tag: 'Hiring' },
  'GET /interview-requests': { id: 'listInterviewRequests', tag: 'Hiring' },
  'GET /interview-requests/{id}': { id: 'getInterviewRequest', tag: 'Hiring' },
  'GET /hooks': { id: 'listHooks', tag: 'Webhooks' },
  'POST /hooks': { id: 'createHook', tag: 'Webhooks' },
  'GET /hooks/{id}': { id: 'getHook', tag: 'Webhooks' },
  'DELETE /hooks/{id}': { id: 'deleteHook', tag: 'Webhooks' },
  'GET /hooks/{id}/deliveries': { id: 'listHookDeliveries', tag: 'Webhooks' },
  'POST /exports': { id: 'createExport', tag: 'Exports' },
  'GET /exports/{id}': { id: 'getExport', tag: 'Exports' },
  'GET /support/reports': { id: 'listSupportReports', tag: 'Support' },
  'GET /support/reports/{id}': { id: 'getSupportReport', tag: 'Support' },
  'PATCH /support/reports/{id}': { id: 'triageSupportReport', tag: 'Support' },
  'GET /support/reports/{id}/screenshot': { id: 'getSupportReportScreenshot', tag: 'Support' },
};

/** `paths` with `operationId` and `tags` on every operation. */
export function nameOperations(paths: Record<string, Record<string, object>>): Record<string, Record<string, object>> {
  return Object.fromEntries(
    Object.entries(paths).map(([path, item]) => [
      path,
      Object.fromEntries(
        Object.entries(item).map(([method, op]) => {
          const named = V1_OPERATIONS[`${method.toUpperCase()} ${path}`];
          return [method, named ? { operationId: named.id, tags: [named.tag], ...op } : op];
        }),
      ),
    ]),
  );
}

/**
 * The outgoing events as OpenAPI 3.1 `webhooks`, which tools read, next to our
 * older `x-webhooks`. Built from the same payload schemas, so they cannot differ.
 */
export function webhookOperations(payloads: Record<string, { schema: object }>): Record<string, object> {
  const header = (name: string, description: string) => ({ name, in: 'header', required: true, description, schema: { type: 'string' } });
  return Object.fromEntries(
    Object.entries(payloads).map(([key, { schema }]) => {
      const event = key.replace(/@\d+$/, '');
      return [
        key,
        {
          post: {
            summary: event,
            security: [],
            parameters: [
              header('X-Event', 'The event name.'),
              header('X-Signature', 'Hex HMAC-SHA256 of the exact request body under the hook’s secret.'),
              { ...header('X-Signature-Previous', 'Only for 24 hours after the hook’s secret was rotated: the same HMAC under the replaced secret.'), required: false },
              header('X-Delivery-Id', 'The same on every attempt of one event: deduplicate on it.'),
            ],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['event', 'data', 'sentAt'],
                    properties: { event: { const: event }, data: schema, sentAt: { type: 'string', format: 'date-time', description: 'When this attempt was sent.' } },
                  },
                },
              },
            },
            responses: { '2XX': { description: 'Received. A 5xx, 408, 429 or no answer is retried, anything else is not.' } },
          },
        },
      ];
    }),
  );
}
