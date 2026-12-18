import { z } from 'zod';
import { instant, listQuery, semesterCreate, uuid } from '../../../../contracts/schemas';
import { semesterResponse } from '../../../../contracts/accounts';
import { accountMutation, accountRequest, writeAccount } from '../../../../server/account-http';
import { failure, success } from '../../../../server/http';

const querySchema = listQuery.omit({ course_id: true, semester_id: true });
const cursorSchema = z.tuple([instant, uuid]);

export function GET(request: Request) {
  return accountRequest(async (student, id) => {
    const inputs = new URL(request.url).searchParams;
    const query = querySchema.safeParse(Object.fromEntries(inputs));
    if (!query.success || inputs.size !== new Set(inputs.keys()).size) return failure('VALIDATION_ERROR', 'Invalid semester list query.', id);
    const { limit, cursor } = query.data;
    let rows = student.db.from('semesters').select('*').eq('owner_id', student.userId)
      .order('created_at').order('id').limit(limit + 1);
    if (cursor) {
      let tuple;
      try { tuple = cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))); }
      catch { return failure('VALIDATION_ERROR', 'Invalid semester page cursor.', id); }
      const [created, lastId] = tuple;
      rows = rows.or('created_at.gt.' + created + ',and(created_at.eq.' + created + ',id.gt.' + lastId + ')');
    }
    const { data, error } = await rows;
    if (error) throw error;
    const page = z.array(semesterResponse).parse(data.slice(0, limit));
    const last = page.at(-1);
    const nextCursor = data.length > limit && last
      ? Buffer.from(JSON.stringify([last.created_at, last.id])).toString('base64url') : null;
    return success(page, id, { nextCursor });
  });
}

export function POST(request: Request) {
  return accountMutation(request, semesterCreate, (student, id, body, key) => writeAccount(student, id, 'semester', key, body, semesterResponse));
}
