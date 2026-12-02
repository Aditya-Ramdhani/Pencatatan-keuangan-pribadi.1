import { NextRequest } from "next/server";
import { verifySession, SessionPayload } from "@/lib/auth";

export async function getMobileSession(request: NextRequest): Promise<SessionPayload | null> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.slice(7).trim();
  if (!token) return null;

  return verifySession(token);
}
