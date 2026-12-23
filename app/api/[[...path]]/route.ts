import { getStore } from "@/src/prisma";
import { handleApiRequest } from "@/src/api-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// /api/pay performs several sequential writes against managed PostgreSQL.
// Allow enough time for remote database latency on Vercel.
export const maxDuration = 60;

function dispatch(request: Request): Promise<Response> {
  try {
    return handleApiRequest(request, getStore());
  } catch (error) {
    console.error("Could not initialize Prisma store:", error);
    return Promise.resolve(new Response(JSON.stringify({
      error: { code: "DATABASE_NOT_CONFIGURED", message: "服务器数据库尚未配置，请设置 DATABASE_URL" },
    }), {
      status: 503,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    }));
  }
}

export const GET = dispatch;
export const POST = dispatch;
export const PUT = dispatch;
