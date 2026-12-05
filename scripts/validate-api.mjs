import SwaggerParser from '@apidevtools/swagger-parser';
const api = await SwaggerParser.validate('docs/models/openapi.json');
const operations = Object.values(api.paths).flatMap(path => Object.values(path)).filter(op => op.operationId);
const ids = operations.map(op => op.operationId);
if (new Set(ids).size !== ids.length) throw new Error('Duplicate operation IDs');
for (const op of operations) {
  if (!op['x-roles'] || !op['x-rate-limit']) throw new Error(`Missing policy: ${op.operationId}`);
}
console.log(`OpenAPI validated: ${operations.length} operations.`);
