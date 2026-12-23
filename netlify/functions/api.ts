import { handleApiRequest } from '../../server/apiCore.ts';

export default async function handler(req: Request): Promise<Response> {
  try {
    return await handleApiRequest(req);
  } catch (err) {
    console.error('Unhandled API function error:', err instanceof Error ? err.message : 'unknown');
    return new Response(
      JSON.stringify({
        error: 'সার্ভারে অভ্যন্তরীণ ত্রুটি হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
        code: 'INTERNAL_ERROR',
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}

export const config = {
  path: '/api/*',
};
