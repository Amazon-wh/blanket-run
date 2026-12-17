import { verifyDynamoDbAccess } from '../db/dynamodb.ts';
import { assertLocalDynamoDbEndpoint } from './dynamodb-safety.ts';

assertLocalDynamoDbEndpoint(process.env.DYNAMODB_ENDPOINT);
await verifyDynamoDbAccess();
console.log(`DynamoDB table ${process.env.TABLE_NAME} and GSI1-GSI3 are readable.`);
