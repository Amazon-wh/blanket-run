import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from '@aws-sdk/client-dynamodb';
import type {
  DeleteCommandInput,
  GetCommandInput,
  PutCommandInput,
  QueryCommandInput,
  TransactWriteCommandInput,
  UpdateCommandInput,
} from '@aws-sdk/lib-dynamodb';
import type { DynamoRepository } from '../../src/config/dynamodb';

type Item = Record<string, unknown>;

function clone<T>(obj: T): T {
  return structuredClone(obj);
}

function makeKey(pk: string, sk: string): string {
  return `${pk}\u0000${sk}`;
}

function splitAssignments(expr: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function resolveName(token: string, names?: Record<string, string>): string {
  const trimmed = token.trim();
  if (names && trimmed in names) {
    return names[trimmed];
  }
  return trimmed;
}

function resolveValue(
  expr: string,
  item: Item | undefined,
  names?: Record<string, string>,
  values?: Record<string, unknown>,
): unknown {
  const trimmed = expr.trim();

  if (trimmed.startsWith(':')) {
    return values ? clone(values[trimmed]) : undefined;
  }

  const ifNotExistsArithMatch = trimmed.match(
    /^if_not_exists\(\s*([^,]+)\s*,\s*([^)]+)\s*\)\s*([+-])\s*(:\w+)$/,
  );
  if (ifNotExistsArithMatch) {
    const attrName = resolveName(ifNotExistsArithMatch[1], names);
    const fallbackVal = resolveValue(ifNotExistsArithMatch[2], item, names, values);
    const op = ifNotExistsArithMatch[3];
    const deltaVal = Number(resolveValue(ifNotExistsArithMatch[4], item, names, values));
    const existing = item?.[attrName];
    const base = Number(existing !== undefined ? existing : fallbackVal);
    return op === '+' ? base + deltaVal : base - deltaVal;
  }

  const attrArithMatch = trimmed.match(/^([A-Za-z0-9_#]+)\s*([+-])\s*(:\w+)$/);
  if (attrArithMatch) {
    const attrName = resolveName(attrArithMatch[1], names);
    const op = attrArithMatch[2];
    const deltaVal = Number(resolveValue(attrArithMatch[3], item, names, values));
    const base = Number(item?.[attrName] ?? 0);
    return op === '+' ? base + deltaVal : base - deltaVal;
  }

  const ifNotExistsMatch = trimmed.match(/^if_not_exists\(\s*([^,]+)\s*,\s*([^)]+)\s*\)$/);
  if (ifNotExistsMatch) {
    const attrName = resolveName(ifNotExistsMatch[1], names);
    const fallbackVal = resolveValue(ifNotExistsMatch[2], item, names, values);
    return item && item[attrName] !== undefined ? clone(item[attrName]) : fallbackVal;
  }

  return undefined;
}

function splitTopLevelBoolean(expr: string, operator: 'AND' | 'OR'): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let lastIdx = 0;
  const upper = expr.toUpperCase();
  const len = expr.length;
  const opLen = operator.length;

  for (let i = 0; i < len; i += 1) {
    const ch = expr[i];
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
    } else if (depth === 0 && upper.startsWith(operator, i)) {
      const prevChar = i === 0 ? ' ' : expr[i - 1];
      const nextChar = i + opLen >= len ? ' ' : expr[i + opLen];
      if (/\s/.test(prevChar) && /\s/.test(nextChar)) {
        parts.push(expr.slice(lastIdx, i).trim());
        lastIdx = i + opLen;
        i += opLen - 1;
      }
    }
  }

  if (parts.length === 0) {
    return null;
  }
  parts.push(expr.slice(lastIdx).trim());
  return parts;
}

function stripOuterParens(expr: string): string {
  let current = expr.trim();
  while (current.startsWith('(') && current.endsWith(')')) {
    let depth = 0;
    let wrapsAll = true;
    for (let i = 0; i < current.length; i += 1) {
      if (current[i] === '(') depth += 1;
      else if (current[i] === ')') depth -= 1;
      if (depth === 0 && i < current.length - 1) {
        wrapsAll = false;
        break;
      }
    }
    if (!wrapsAll) break;
    current = current.slice(1, -1).trim();
  }
  return current;
}

function evaluateCondition(
  condition: string | undefined,
  item: Item | undefined,
  names?: Record<string, string>,
  values?: Record<string, unknown>,
): boolean {
  if (!condition) return true;
  const expr = stripOuterParens(condition);

  const orParts = splitTopLevelBoolean(expr, 'OR');
  if (orParts) {
    return orParts.some((part) => evaluateCondition(part, item, names, values));
  }

  const andParts = splitTopLevelBoolean(expr, 'AND');
  if (andParts) {
    return andParts.every((part) => evaluateCondition(part, item, names, values));
  }

  const attrNotExistsMatch = expr.match(/^attribute_not_exists\(\s*([^)]+)\s*\)$/);
  if (attrNotExistsMatch) {
    const attrName = resolveName(attrNotExistsMatch[1], names);
    if (attrName === 'PK' || attrName === 'SK') {
      return item === undefined;
    }
    return item === undefined || item[attrName] === undefined;
  }

  const attrExistsMatch = expr.match(/^attribute_exists\(\s*([^)]+)\s*\)$/);
  if (attrExistsMatch) {
    const attrName = resolveName(attrExistsMatch[1], names);
    if (attrName === 'PK' || attrName === 'SK') {
      return item !== undefined;
    }
    return item !== undefined && item[attrName] !== undefined;
  }

  const compMatch = expr.match(/^([^\s<>=]+)\s*(<=|>=|<>|=|<|>)\s*(:\w+)$/);
  if (compMatch) {
    const attrName = resolveName(compMatch[1], names);
    const op = compMatch[2];
    const expected = values?.[compMatch[3]];
    if (!item) return false;
    const actual = item[attrName];
    if (op === '=') return actual === expected;
    if (op === '<>') return actual !== expected;
    if (typeof actual !== 'number' || typeof expected !== 'number') return false;
    if (op === '>=') return actual >= expected;
    if (op === '<=') return actual <= expected;
    if (op === '>') return actual > expected;
    if (op === '<') return actual < expected;
  }

  throw new Error(`Unsupported ConditionExpression in test double: ${expr}`);
}

function applyUpdateExpression(
  existing: Item | undefined,
  key: { PK: string; SK: string },
  updateExpression: string,
  names?: Record<string, string>,
  values?: Record<string, unknown>,
): Item {
  const target: Item = existing ? clone(existing) : { PK: key.PK, SK: key.SK };

  const removeIdx = updateExpression.search(/\bREMOVE\b/i);
  const setPart =
    removeIdx >= 0 ? updateExpression.slice(0, removeIdx) : updateExpression;
  const removePart = removeIdx >= 0 ? updateExpression.slice(removeIdx) : '';

  const cleanedSet = setPart.replace(/^\s*SET\s+/i, '').trim();
  if (cleanedSet) {
    for (const assignment of splitAssignments(cleanedSet)) {
      const eqIdx = assignment.indexOf('=');
      if (eqIdx < 0) continue;
      const lhs = resolveName(assignment.slice(0, eqIdx), names);
      const rhs = assignment.slice(eqIdx + 1);
      target[lhs] = resolveValue(rhs, existing, names, values);
    }
  }

  if (removePart) {
    const cleanedRemove = removePart.replace(/^\s*REMOVE\s+/i, '').trim();
    for (const attrToken of splitAssignments(cleanedRemove)) {
      const attrName = resolveName(attrToken, names);
      delete target[attrName];
    }
  }

  return target;
}

export class InMemoryDynamoRepository implements Pick<
  DynamoRepository,
  | 'getTableName'
  | 'getItem'
  | 'putItem'
  | 'updateItem'
  | 'deleteItem'
  | 'queryItems'
  | 'transactWrite'
  | 'checkTableConnectivity'
> {
  private readonly tableName = 'BlanketRun';
  private store = new Map<string, Item>();

  getTableName(): string {
    return this.tableName;
  }

  seedItem(item: Item): void {
    const pk = String(item.PK);
    const sk = String(item.SK);
    this.store.set(makeKey(pk, sk), clone(item));
  }

  inspectItem(pk: string, sk: string): Item | null {
    const found = this.store.get(makeKey(pk, sk));
    return found ? clone(found) : null;
  }

  inspectAll(): Item[] {
    return Array.from(this.store.values()).map((item) => clone(item));
  }

  clear(): void {
    this.store.clear();
  }

  async getItem<T extends Item>(
    key: { PK: string; SK: string },
    _options?: Omit<GetCommandInput, 'TableName' | 'Key'>,
  ): Promise<T | null> {
    const item = this.store.get(makeKey(key.PK, key.SK));
    return item ? (clone(item) as T) : null;
  }

  async putItem<T extends Item>(
    item: T,
    options?: Omit<PutCommandInput, 'TableName' | 'Item'>,
  ): Promise<void> {
    const pk = String(item.PK);
    const sk = String(item.SK);
    const existing = this.store.get(makeKey(pk, sk));
    const ok = evaluateCondition(
      options?.ConditionExpression,
      existing,
      options?.ExpressionAttributeNames,
      options?.ExpressionAttributeValues,
    );
    if (!ok) {
      throw new ConditionalCheckFailedException({
        $metadata: {},
        message: 'Conditional check failed',
      });
    }
    this.store.set(makeKey(pk, sk), clone(item));
  }

  async updateItem(
    key: { PK: string; SK: string },
    options: Omit<UpdateCommandInput, 'TableName' | 'Key'>,
  ) {
    const existing = this.store.get(makeKey(key.PK, key.SK));
    const ok = evaluateCondition(
      options.ConditionExpression,
      existing,
      options.ExpressionAttributeNames,
      options.ExpressionAttributeValues,
    );
    if (!ok) {
      throw new ConditionalCheckFailedException({
        $metadata: {},
        message: 'Conditional check failed',
      });
    }

    const updated = applyUpdateExpression(
      existing,
      key,
      options.UpdateExpression ?? '',
      options.ExpressionAttributeNames,
      options.ExpressionAttributeValues,
    );
    this.store.set(makeKey(key.PK, key.SK), updated);
    return {
      $metadata: {},
      Attributes: clone(updated),
    };
  }

  async deleteItem(
    key: { PK: string; SK: string },
    _options?: Omit<DeleteCommandInput, 'TableName' | 'Key'>,
  ): Promise<void> {
    this.store.delete(makeKey(key.PK, key.SK));
  }

  async queryItems<T extends Item>(
    input: Omit<QueryCommandInput, 'TableName'>,
  ): Promise<{ items: T[]; lastEvaluatedKey?: Record<string, unknown> }> {
    const indexName = input.IndexName;
    const pkAttr = indexName ? `${indexName}PK` : 'PK';
    const skAttr = indexName ? `${indexName}SK` : 'SK';

    const expr = input.KeyConditionExpression ?? '';
    const values = input.ExpressionAttributeValues ?? {};

    const pkMatch = expr.match(new RegExp(`${pkAttr}\\s*=\\s*(:\\w+)`));
    if (!pkMatch) {
      throw new Error(`Unsupported KeyConditionExpression: ${expr}`);
    }
    const targetPk = values[pkMatch[1]];

    const skPrefixMatch = expr.match(
      new RegExp(`begins_with\\(\\s*${skAttr}\\s*,\\s*(:\\w+)\\s*\\)`),
    );
    const skPrefix = skPrefixMatch ? String(values[skPrefixMatch[1]]) : undefined;

    let matched = Array.from(this.store.values()).filter((item) => {
      if (item[pkAttr] !== targetPk) return false;
      if (skPrefix !== undefined) {
        const skVal = item[skAttr];
        if (typeof skVal !== 'string' || !skVal.startsWith(skPrefix)) return false;
      }
      return true;
    });

    matched.sort((a, b) => {
      const sa = String(a[skAttr] ?? '');
      const sb = String(b[skAttr] ?? '');
      return input.ScanIndexForward === false ? sb.localeCompare(sa) : sa.localeCompare(sb);
    });

    if (input.ExclusiveStartKey) {
      const startPk = input.ExclusiveStartKey.PK;
      const startSk = input.ExclusiveStartKey.SK;
      const startIdx = matched.findIndex((i) => i.PK === startPk && i.SK === startSk);
      if (startIdx >= 0) {
        matched = matched.slice(startIdx + 1);
      }
    }

    const limit = input.Limit ?? matched.length;
    const scannedWindow = matched.slice(0, limit);
    const hasMore = matched.length > limit;
    const lastScanned =
      hasMore && scannedWindow.length > 0
        ? scannedWindow[scannedWindow.length - 1]
        : undefined;

    let filtered = scannedWindow;
    if (input.FilterExpression) {
      const containsMatch = input.FilterExpression.match(
        /contains\(\s*(\w+)\s*,\s*(:\w+)\s*\)/,
      );
      if (containsMatch) {
        const listAttr = containsMatch[1];
        const targetVal = values[containsMatch[2]];
        filtered = scannedWindow.filter(
          (item) => Array.isArray(item[listAttr]) && item[listAttr].includes(targetVal),
        );
      }
    }

    const lastEvaluatedKey = lastScanned
      ? {
          PK: lastScanned.PK,
          SK: lastScanned.SK,
          ...(indexName ? { [pkAttr]: lastScanned[pkAttr], [skAttr]: lastScanned[skAttr] } : {}),
        }
      : undefined;

    return {
      items: filtered.map((i) => clone(i) as T),
      lastEvaluatedKey,
    };
  }

  async transactWrite(
    transactItems: NonNullable<TransactWriteCommandInput['TransactItems']>,
    _clientRequestToken?: string,
  ): Promise<void> {
    const workingStore = new Map<string, Item>();
    for (const [k, v] of this.store.entries()) {
      workingStore.set(k, clone(v));
    }

    const touchedKeys = new Set<string>();
    const reasons: Array<{ Code: string }> = [];
    let failed = false;

    for (const entry of transactItems) {
      if (entry.Put) {
        const item = entry.Put.Item as Item;
        const composite = makeKey(String(item.PK), String(item.SK));
        if (touchedKeys.has(composite)) {
          throw new TransactionCanceledException({
            $metadata: {},
            message: 'Transaction cannot target the same item twice',
          });
        }
        touchedKeys.add(composite);

        const existing = workingStore.get(composite);
        const ok = evaluateCondition(
          entry.Put.ConditionExpression,
          existing,
          entry.Put.ExpressionAttributeNames,
          entry.Put.ExpressionAttributeValues,
        );
        reasons.push({ Code: ok ? 'None' : 'ConditionalCheckFailed' });
        if (!ok) {
          failed = true;
        } else {
          workingStore.set(composite, clone(item));
        }
      } else if (entry.Update) {
        const key = entry.Update.Key as { PK: string; SK: string };
        const composite = makeKey(key.PK, key.SK);
        if (touchedKeys.has(composite)) {
          throw new TransactionCanceledException({
            $metadata: {},
            message: 'Transaction cannot target the same item twice',
          });
        }
        touchedKeys.add(composite);

        const existing = workingStore.get(composite);
        const ok = evaluateCondition(
          entry.Update.ConditionExpression,
          existing,
          entry.Update.ExpressionAttributeNames,
          entry.Update.ExpressionAttributeValues,
        );
        reasons.push({ Code: ok ? 'None' : 'ConditionalCheckFailed' });
        if (!ok) {
          failed = true;
        } else {
          const updated = applyUpdateExpression(
            existing,
            key,
            entry.Update.UpdateExpression ?? '',
            entry.Update.ExpressionAttributeNames,
            entry.Update.ExpressionAttributeValues,
          );
          workingStore.set(composite, updated);
        }
      } else if (entry.ConditionCheck) {
        const key = entry.ConditionCheck.Key as { PK: string; SK: string };
        const composite = makeKey(key.PK, key.SK);
        if (touchedKeys.has(composite)) {
          throw new TransactionCanceledException({
            $metadata: {},
            message: 'Transaction cannot target the same item twice',
          });
        }
        touchedKeys.add(composite);

        const existing = workingStore.get(composite);
        const ok = evaluateCondition(
          entry.ConditionCheck.ConditionExpression,
          existing,
          entry.ConditionCheck.ExpressionAttributeNames,
          entry.ConditionCheck.ExpressionAttributeValues,
        );
        reasons.push({ Code: ok ? 'None' : 'ConditionalCheckFailed' });
        if (!ok) {
          failed = true;
        }
      }
    }

    if (failed) {
      throw new TransactionCanceledException({
        $metadata: {},
        message: 'Transaction canceled due to conditional check failure',
        CancellationReasons: reasons,
      });
    }

    this.store = workingStore;
  }

  async checkTableConnectivity(): Promise<boolean> {
    return true;
  }
}
