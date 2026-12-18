import 'dotenv/config';
import { DynamoRepository, getTableName } from '../config/dynamodb';
import { assertSeedSafety, seedDatabase } from './seed-data';

async function main(): Promise<void> {
  const { mode } = assertSeedSafety({
    nodeEnv: process.env.NODE_ENV,
    dynamoDbEndpoint: process.env.DYNAMODB_ENDPOINT,
    tableName: getTableName(),
    argv: process.argv.slice(2),
    allowRemoteSeed: process.env.ALLOW_REMOTE_SEED,
  });

  const repo = new DynamoRepository();
  const summary = await seedDatabase(repo);

  console.log(
    `Seeded ${mode} DynamoDB table "${repo.getTableName()}": ${summary.created} created, ${summary.skipped} skipped (${summary.total} total items).`,
  );
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
