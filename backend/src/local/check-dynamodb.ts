import { verifyDynamoDbAccess } from '../db/dynamodb.js';
import { assertLocalDynamoDbEndpoint } from './dynamodb-safety.js';

assertLocalDynamoDbEndpoint(process.env.DYNAMODB_ENDPOINT);
await verifyDynamoDbAccess();
console.log(`DynamoDB table ${process.env.TABLE_NAME} and GSI1-GSI3 are readable.`);
