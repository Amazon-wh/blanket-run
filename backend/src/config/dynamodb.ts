
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { dynamoDBClient } from './aws.js';

export const dynamoDBDocumentClient =
  DynamoDBDocumentClient.from(dynamoDBClient, {
    marshallOptions: {
      removeUndefinedValues: true,
    },
  });
