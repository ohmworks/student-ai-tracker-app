import { z } from 'zod';
export const mutationResult = z.object({ status: z.number().int(), data: z.unknown().optional() });
