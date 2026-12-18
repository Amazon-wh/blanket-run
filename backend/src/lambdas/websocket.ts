// Phase 0 placeholder: rejects connections until JWT checks are added in Phase 4.
export const handler = async (event: { requestContext: { routeKey: string } }) => ({
  statusCode: event.requestContext.routeKey === '$connect' ? 401 : 200,
});
