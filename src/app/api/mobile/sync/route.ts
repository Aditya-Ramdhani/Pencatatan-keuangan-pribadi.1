import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getMobileSession } from "@/lib/mobile-auth";

type SyncEntity = "wallet" | "category" | "transaction" | "budget";
type SyncAction = "CREATE" | "UPDATE" | "DELETE";

interface SyncOperation {
  entity: SyncEntity;
  action: SyncAction;
  recordId: string;
  payload?: Record<string, any>;
}

async function fetchUserSnapshot(userId: string) {
  const [wallets, categories, transactions, budgets] = await Promise.all([
    prisma.wallet.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    prisma.category.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    prisma.transaction.findMany({ where: { userId }, orderBy: { transactionDate: "desc" } }),
    prisma.budget.findMany({ where: { userId }, orderBy: { month: "desc" } }),
  ]);

  return {
    serverTime: new Date().toISOString(),
    wallets,
    categories,
    transactions,
    budgets,
  };
}

export async function GET(request: NextRequest) {
  const session = await getMobileSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const snapshot = await fetchUserSnapshot(session.userId);
    return NextResponse.json(snapshot);
  } catch (error) {
    console.error("Mobile sync GET error:", error);
    return NextResponse.json({ error: "Gagal mengambil data sinkronisasi." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = await getMobileSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const operations: SyncOperation[] = Array.isArray(body?.operations) ? body.operations : [];
    const userId = session.userId;

    await prisma.$transaction(async (tx) => {
      for (const op of operations) {
        const p = op.payload || {};

        if (op.entity === "wallet") {
          if (op.action === "CREATE") {
            await tx.wallet.upsert({
              where: { id: op.recordId },
              update: {
                name: String(p.name || "Dompet"),
                type: String(p.type || "CASH"),
                color: p.color ? String(p.color) : "#10b981",
              },
              create: {
                id: op.recordId,
                userId,
                name: String(p.name || "Dompet"),
                type: String(p.type || "CASH"),
                balance: Number(p.balance) || 0,
                color: p.color ? String(p.color) : "#10b981",
              },
            });
          } else if (op.action === "UPDATE") {
            await tx.wallet.updateMany({
              where: { id: op.recordId, userId },
              data: {
                name: String(p.name || "Dompet"),
                type: String(p.type || "CASH"),
                balance: Number(p.balance) || 0,
                color: p.color ? String(p.color) : "#10b981",
              },
            });
          } else if (op.action === "DELETE") {
            await tx.wallet.deleteMany({ where: { id: op.recordId, userId } });
          }
        } else if (op.entity === "category") {
          if (op.action === "CREATE") {
            await tx.category.upsert({
              where: { id: op.recordId },
              update: {
                name: String(p.name || "Kategori"),
                type: String(p.type || "EXPENSE"),
                icon: String(p.icon || "Tag"),
                color: String(p.color || "#6b7280"),
              },
              create: {
                id: op.recordId,
                userId,
                name: String(p.name || "Kategori"),
                type: String(p.type || "EXPENSE"),
                icon: String(p.icon || "Tag"),
                color: String(p.color || "#6b7280"),
              },
            });
          } else if (op.action === "UPDATE") {
            await tx.category.updateMany({
              where: { id: op.recordId, userId },
              data: {
                name: String(p.name || "Kategori"),
                type: String(p.type || "EXPENSE"),
                icon: String(p.icon || "Tag"),
                color: String(p.color || "#6b7280"),
              },
            });
          } else if (op.action === "DELETE") {
            await tx.category.deleteMany({ where: { id: op.recordId, userId } });
          }
        } else if (op.entity === "transaction") {
          if (op.action === "CREATE") {
            const existing = await tx.transaction.findFirst({
              where: { id: op.recordId, userId },
            });
            if (!existing) {
              const amount = Number(p.amount) || 0;
              const type = String(p.type || "EXPENSE");
              const walletId = String(p.walletId);
              const toWalletId = p.toWalletId ? String(p.toWalletId) : null;
              const categoryId = type === "TRANSFER" ? null : p.categoryId ? String(p.categoryId) : null;
              const transactionDate = p.transactionDate ? new Date(p.transactionDate) : new Date();

              if (type === "TRANSFER" && toWalletId) {
                await tx.wallet.updateMany({
                  where: { id: walletId, userId },
                  data: { balance: { decrement: amount } },
                });
                await tx.wallet.updateMany({
                  where: { id: toWalletId, userId },
                  data: { balance: { increment: amount } },
                });
              } else if (type === "EXPENSE") {
                await tx.wallet.updateMany({
                  where: { id: walletId, userId },
                  data: { balance: { decrement: amount } },
                });
              } else if (type === "INCOME") {
                await tx.wallet.updateMany({
                  where: { id: walletId, userId },
                  data: { balance: { increment: amount } },
                });
              }

              await tx.transaction.create({
                data: {
                  id: op.recordId,
                  userId,
                  walletId,
                  toWalletId: type === "TRANSFER" ? toWalletId : null,
                  categoryId,
                  type,
                  amount,
                  note: p.note ? String(p.note) : null,
                  transactionDate,
                },
              });
            }
          } else if (op.action === "UPDATE") {
            const existing = await tx.transaction.findFirst({
              where: { id: op.recordId, userId },
            });
            if (existing) {
              // Revert old balance
              if (existing.type === "EXPENSE") {
                await tx.wallet.updateMany({
                  where: { id: existing.walletId, userId },
                  data: { balance: { increment: existing.amount } },
                });
              } else if (existing.type === "INCOME") {
                await tx.wallet.updateMany({
                  where: { id: existing.walletId, userId },
                  data: { balance: { decrement: existing.amount } },
                });
              } else if (existing.type === "TRANSFER" && existing.toWalletId) {
                await tx.wallet.updateMany({
                  where: { id: existing.walletId, userId },
                  data: { balance: { increment: existing.amount } },
                });
                await tx.wallet.updateMany({
                  where: { id: existing.toWalletId, userId },
                  data: { balance: { decrement: existing.amount } },
                });
              }

              const amount = Number(p.amount) || 0;
              const type = String(p.type || "EXPENSE");
              const walletId = String(p.walletId);
              const toWalletId = p.toWalletId ? String(p.toWalletId) : null;
              const categoryId = type === "TRANSFER" ? null : p.categoryId ? String(p.categoryId) : null;
              const transactionDate = p.transactionDate ? new Date(p.transactionDate) : new Date();

              // Apply new balance
              if (type === "TRANSFER" && toWalletId) {
                await tx.wallet.updateMany({
                  where: { id: walletId, userId },
                  data: { balance: { decrement: amount } },
                });
                await tx.wallet.updateMany({
                  where: { id: toWalletId, userId },
                  data: { balance: { increment: amount } },
                });
              } else if (type === "EXPENSE") {
                await tx.wallet.updateMany({
                  where: { id: walletId, userId },
                  data: { balance: { decrement: amount } },
                });
              } else if (type === "INCOME") {
                await tx.wallet.updateMany({
                  where: { id: walletId, userId },
                  data: { balance: { increment: amount } },
                });
              }

              await tx.transaction.update({
                where: { id: existing.id },
                data: {
                  walletId,
                  toWalletId: type === "TRANSFER" ? toWalletId : null,
                  categoryId,
                  type,
                  amount,
                  note: p.note ? String(p.note) : null,
                  transactionDate,
                },
              });
            }
          } else if (op.action === "DELETE") {
            const existing = await tx.transaction.findFirst({
              where: { id: op.recordId, userId },
            });
            if (existing) {
              if (existing.type === "EXPENSE") {
                await tx.wallet.updateMany({
                  where: { id: existing.walletId, userId },
                  data: { balance: { increment: existing.amount } },
                });
              } else if (existing.type === "INCOME") {
                await tx.wallet.updateMany({
                  where: { id: existing.walletId, userId },
                  data: { balance: { decrement: existing.amount } },
                });
              } else if (existing.type === "TRANSFER" && existing.toWalletId) {
                await tx.wallet.updateMany({
                  where: { id: existing.walletId, userId },
                  data: { balance: { increment: existing.amount } },
                });
                await tx.wallet.updateMany({
                  where: { id: existing.toWalletId, userId },
                  data: { balance: { decrement: existing.amount } },
                });
              }

              await tx.transaction.delete({ where: { id: existing.id } });
            }
          }
        } else if (op.entity === "budget") {
          if (op.action === "CREATE" || op.action === "UPDATE") {
            const categoryId = String(p.categoryId);
            const month = String(p.month);
            const amount = Number(p.amount) || 0;
            await tx.budget.upsert({
              where: {
                userId_categoryId_month: {
                  userId,
                  categoryId,
                  month,
                },
              },
              update: { amount },
              create: {
                id: op.recordId,
                userId,
                categoryId,
                month,
                amount,
              },
            });
          } else if (op.action === "DELETE") {
            await tx.budget.deleteMany({ where: { id: op.recordId, userId } });
          }
        }
      }
    });

    const snapshot = await fetchUserSnapshot(userId);
    return NextResponse.json({
      ...snapshot,
      syncedCount: operations.length,
    });
  } catch (error) {
    console.error("Mobile sync POST error:", error);
    return NextResponse.json({ error: "Gagal menyinkronkan data." }, { status: 500 });
  }
}
