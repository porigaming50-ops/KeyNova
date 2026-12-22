import { handleApiRequest } from '../../server/apiCore.ts';

export default async function handler(req: Request): Promise<Response> {
  return handleApiRequest(req);
}

export const config = {
  path: '/api/*',
};
