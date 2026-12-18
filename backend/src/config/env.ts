
import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),

   COGNITO_USER_POOL_ID: z.string().optional(),

   COGNITO_CLIENT_ID: z.string().optional(),

  HOST: z.string().default('0.0.0.0'),

  PORT: z.coerce.number().int().positive().default(3000),

  AWS_REGION: z.string().default('ap-south-1'),

  DYNAMODB_TABLE_NAME: z.string().default('BlanketRun'),

  DYNAMODB_ENDPOINT: z.string().url().optional(),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('Invalid environment configuration:');
  console.error(parsedEnv.error.flatten().fieldErrors);
  throw new Error('Environment validation failed');
}

export const env = parsedEnv.data;
