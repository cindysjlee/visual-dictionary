// DynamoDB 저장소(LearningRecord: PK userId, SK termId). 탈퇴 표시는 같은 테이블의 termId "#deleted" 항목(TTL 속성 ttl)
import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { BatchWriteCommand, DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { VIEW_TTL_DAYS, type ActivityRepo } from "./activity.ts";
import { deletable } from "./cleanup.ts";
import { noteKey, quizKey, splitItems, type Item } from "./items.ts";
import type { NoteDoc, NoteRepo } from "./note.ts";
import type { OwnedItem } from "./orphans.ts";
import type { ProgressRepo } from "./progress.ts";
import type { QuizRepo } from "./quiz.ts";

export const MARKER = "#deleted";
/** 탈퇴 표시 유지 시간: 액세스 토큰(1시간)보다 길게 */
export const MARKER_TTL_SECONDS = 2 * 60 * 60;

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const nowSec = () => Math.floor(Date.now() / 1000);

async function queryAll(table: string, userId: string): Promise<Item[]> {
  const items: Item[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const out = await doc.send(
      new QueryCommand({ TableName: table, KeyConditionExpression: "userId = :u", ExpressionAttributeValues: { ":u": userId }, ExclusiveStartKey: start }),
    );
    items.push(...((out.Items ?? []) as Item[]));
    start = out.LastEvaluatedKey;
  } while (start);
  return items;
}

const isLiveMarker = (i: Item) => i.termId === MARKER && (i.ttl ?? 0) > nowSec();

/** 고아 기록 정리용: 테이블 전체를 userId·termId만 읽는다(키만, 읽기 비용 최소) */
export async function scanOwnedItems(table: string): Promise<OwnedItem[]> {
  const items: OwnedItem[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const out = await doc.send(
      new ScanCommand({ TableName: table, ProjectionExpression: "#u, #t", ExpressionAttributeNames: { "#u": "userId", "#t": "termId" }, ExclusiveStartKey: start }),
    );
    items.push(...((out.Items ?? []) as OwnedItem[]));
    start = out.LastEvaluatedKey;
  } while (start);
  return items;
}

export function dynamoProgressRepo(table: string): ProgressRepo {
  return {
    async list(userId) {
      const items = await queryAll(table, userId);
      // 학습 기록·퀴즈 기록·노트 있음 표시를 항목 SK로 가른다(퀴즈·노트가 완독 기록에 섞이지 않게, items.ts). 노트 본문은 응답에 싣지 않는다
      return { withdrawn: items.some(isLiveMarker), ...splitItems(items) };
    },
    async put(userId, record) {
      try {
        await doc.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                // 탈퇴 표시가 없거나(또는 TTL이 지났는데 아직 안 지워졌거나) 할 때만 저장한다
                ConditionCheck: {
                  TableName: table,
                  Key: { userId, termId: MARKER },
                  ConditionExpression: "attribute_not_exists(userId) OR #ttl < :now",
                  ExpressionAttributeNames: { "#ttl": "ttl" },
                  ExpressionAttributeValues: { ":now": nowSec() },
                },
              },
              { Put: { TableName: table, Item: { userId, ...record } } },
            ],
          }),
        );
        return "saved";
      } catch (e) {
        if (e instanceof TransactionCanceledException && e.CancellationReasons?.[0]?.Code === "ConditionalCheckFailed") return "withdrawn";
        throw e;
      }
    },
  };
}

/** 퀴즈 기록(SK quiz:<용어>): 탈퇴 표시 확인 + Put 한 번의 트랜잭션. 같은 용어는 덮어쓴다 */
export function dynamoQuizRepo(table: string): QuizRepo {
  return {
    async putQuiz(userId, quiz) {
      const { termId, ...rest } = quiz;
      try {
        await doc.send(new TransactWriteCommand({ TransactItems: [notWithdrawn(table, userId), { Put: { TableName: table, Item: { userId, termId: quizKey(termId), ...rest } } }] }));
        return "saved";
      } catch (e) {
        if (isWithdrawnCancel(e)) return "withdrawn";
        throw e;
      }
    },
  };
}

/** 노트(SK note:<용어>). 읽기는 같은 파티션 Query 두 개(탈퇴 표시, 노트), 저장은 탈퇴 표시 확인 + 조건부 Put. GetItem·DeleteItem 권한이 필요 없다 */
export function dynamoNoteRepo(table: string): NoteRepo {
  const queryKey = (userId: string, termId: string) =>
    doc.send(new QueryCommand({ TableName: table, KeyConditionExpression: "userId = :u AND termId = :t", ExpressionAttributeValues: { ":u": userId, ":t": termId } })).then((o) => (o.Items?.[0] ?? undefined) as Item | undefined);
  const toDoc = (i: Item | undefined): NoteDoc | null => (i ? { text: i.text ?? "", rev: i.rev ?? 0, updatedAt: i.updatedAt ?? "" } : null);
  const read = async (userId: string, termId: string) => {
    const [marker, note] = await Promise.all([queryKey(userId, MARKER), queryKey(userId, noteKey(termId))]);
    return { note: toDoc(note), withdrawn: !!marker && isLiveMarker(marker) };
  };
  return {
    getNote: read,
    async putNote(userId, termId, text, baseRev, now) {
      const rev = baseRev + 1;
      const updatedAt = now.toISOString();
      try {
        await doc.send(
          new TransactWriteCommand({
            TransactItems: [
              notWithdrawn(table, userId),
              {
                Put: {
                  TableName: table,
                  Item: { userId, termId: noteKey(termId), text, rev, updatedAt },
                  // 새 노트(baseRev 0)는 항목이 없을 때만, 고치는 노트는 항목이 있고 rev가 baseRev일 때만(없는 노트에 baseRev 5로 저장해 rev를 건너뛰는 일을 막는다: 보안 점검)
                  ...(baseRev === 0
                    ? { ConditionExpression: "attribute_not_exists(userId)" }
                    : { ConditionExpression: "#rev = :base", ExpressionAttributeNames: { "#rev": "rev" }, ExpressionAttributeValues: { ":base": baseRev } }),
                },
              },
            ],
          }),
        );
        return { status: "saved", rev, updatedAt };
      } catch (e) {
        if (!(e instanceof TransactionCanceledException)) throw e;
        if (e.CancellationReasons?.[0]?.Code === "ConditionalCheckFailed") return { status: "withdrawn" };
        if (e.CancellationReasons?.[1]?.Code === "ConditionalCheckFailed") return { status: "conflict", note: (await read(userId, termId)).note };
        throw e;
      }
    },
  };
}

/** 탈퇴 표시가 없거나 TTL이 지났을 때만 통과하는 조건(LearningRecord "#deleted"). 학습 기록·최근 본 용어 저장이 같이 쓴다 */
const notWithdrawn = (progressTable: string, userId: string) => ({
  ConditionCheck: {
    TableName: progressTable,
    Key: { userId, termId: MARKER },
    ConditionExpression: "attribute_not_exists(userId) OR #ttl < :now",
    ExpressionAttributeNames: { "#ttl": "ttl" },
    ExpressionAttributeValues: { ":now": nowSec() },
  },
});
const isWithdrawnCancel = (e: unknown) => e instanceof TransactionCanceledException && e.CancellationReasons?.[0]?.Code === "ConditionalCheckFailed";

/** 최근 본 용어(RecentView: PK userId, SK termId, viewedAt, ttl 30일). 저장은 두 테이블 트랜잭션: 탈퇴 표시 확인 + 기록 */
export function dynamoActivityRepo(activityTable: string, progressTable: string): ActivityRepo {
  return {
    async list(userId) {
      // 학습 기록 전체가 아니라 탈퇴 표시 하나만 읽는다(ActivityFn 권한은 GetItem만)
      const [views, marker] = await Promise.all([
        queryAll(activityTable, userId),
        doc.send(new GetCommand({ TableName: progressTable, Key: { userId, termId: MARKER } })).then((r) => r.Item as Item | undefined),
      ]);
      return {
        withdrawn: !!marker && isLiveMarker(marker),
        views: views.filter((i) => (i.ttl ?? 0) > nowSec()).map((i) => ({ termId: i.termId, viewedAt: i.viewedAt ?? "" })),
      };
    },
    async put(userId, view) {
      try {
        await doc.send(
          new TransactWriteCommand({
            TransactItems: [
              notWithdrawn(progressTable, userId),
              { Put: { TableName: activityTable, Item: { userId, ...view, ttl: nowSec() + VIEW_TTL_DAYS * 24 * 60 * 60 } } },
            ],
          }),
        );
        return "saved";
      } catch (e) {
        if (isWithdrawnCancel(e)) return "withdrawn";
        throw e;
      }
    },
  };
}

export const markWithdrawn = (table: string, userId: string) =>
  doc.send(new PutCommand({ TableName: table, Item: { userId, termId: MARKER, ttl: nowSec() + MARKER_TTL_SECONDS } })).then(() => undefined);

export const unmarkWithdrawn = (table: string, userId: string) =>
  doc.send(new DeleteCommand({ TableName: table, Key: { userId, termId: MARKER } })).then(() => undefined);

/** 학습 기록을 모두 지운다(탈퇴 표시는 남김) */
export const deleteRecords = (table: string, userId: string) => deleteAll(table, userId);
/** 최근 본 용어를 모두 지운다(같은 규칙: # 항목은 남김) */
export const deleteActivity = (table: string, userId: string) => deleteAll(table, userId);

/** 그 사용자의 항목을 일괄 삭제(탈퇴 표시 제외, cleanup.ts deletable). 처리 못 한 항목은 몇 번 다시 보내고, 그래도 남으면 던져서 큐가 재시도하게 한다 */
async function deleteAll(table: string, userId: string): Promise<number> {
  const keys = (await queryAll(table, userId)).filter((i) => deletable(i.termId)).map((i) => ({ userId, termId: i.termId }));
  for (let k = 0; k < keys.length; k += 25) {
    let pending = keys.slice(k, k + 25).map((Key) => ({ DeleteRequest: { Key } }));
    for (let attempt = 0; pending.length && attempt < 5; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 100 * 2 ** attempt));
      const out = await doc.send(new BatchWriteCommand({ RequestItems: { [table]: pending } }));
      pending = (out.UnprocessedItems?.[table] ?? []) as typeof pending;
    }
    if (pending.length) throw new Error(`unprocessed deletes: ${pending.length}`);
  }
  return keys.length;
}
