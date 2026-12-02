import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { hashPassword, signSession } from "@/lib/auth";
import { registerSchema } from "@/lib/validations";

const DEFAULT_CATEGORIES = [
  { name: "Makan & Minum", type: "EXPENSE", icon: "Utensils", color: "#f97316" },
  { name: "Transportasi", type: "EXPENSE", icon: "Car", color: "#3b82f6" },
  { name: "Tagihan & Utilitas", type: "EXPENSE", icon: "Receipt", color: "#ef4444" },
  { name: "Belanja", type: "EXPENSE", icon: "ShoppingBag", color: "#ec4899" },
  { name: "Hiburan", type: "EXPENSE", icon: "Gamepad2", color: "#8b5cf6" },
  { name: "Kesehatan", type: "EXPENSE", icon: "HeartPulse", color: "#14b8a6" },
  { name: "Lainnya", type: "EXPENSE", icon: "MoreHorizontal", color: "#6b7280" },
  { name: "Gaji", type: "INCOME", icon: "Banknote", color: "#10b981" },
  { name: "Bonus", type: "INCOME", icon: "Award", color: "#f59e0b" },
  { name: "Investasi", type: "INCOME", icon: "TrendingUp", color: "#6366f1" },
  { name: "Hadiah", type: "INCOME", icon: "Gift", color: "#06b6d4" },
];

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Input tidak valid" },
        { status: 400 }
      );
    }

    const { name, email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase();

    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existing) {
      return NextResponse.json(
        { error: "Email sudah terdaftar. Silakan login." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);

    const newUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email: normalizedEmail,
          passwordHash,
          failedAttempts: 0,
        },
      });

      await tx.wallet.create({
        data: {
          userId: user.id,
          name: "Dompet Utama (Tunai)",
          type: "CASH",
          balance: 0,
          color: "#10b981",
        },
      });

      await tx.category.createMany({
        data: DEFAULT_CATEGORIES.map((cat) => ({
          userId: user.id,
          name: cat.name,
          type: cat.type,
          icon: cat.icon,
          color: cat.color,
        })),
      });

      return user;
    });

    const token = await signSession({
      userId: newUser.id,
      email: newUser.email,
      name: newUser.name,
    });

    return NextResponse.json({
      token,
      user: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email,
      },
    });
  } catch (error) {
    console.error("Mobile register error:", error);
    return NextResponse.json({ error: "Gagal mendaftarkan akun." }, { status: 500 });
  }
}
