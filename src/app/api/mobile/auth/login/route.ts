import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { comparePassword, signSession } from "@/lib/auth";
import { loginSchema } from "@/lib/validations";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Input tidak valid" },
        { status: 400 }
      );
    }

    const { email, password } = parsed.data;
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    if (!user || !user.passwordHash) {
      return NextResponse.json({ error: "Email atau password salah." }, { status: 401 });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minutesLeft = Math.ceil((user.lockedUntil.getTime() - Date.now()) / (60 * 1000));
      return NextResponse.json(
        {
          error: `Akun terkunci sementara. Coba lagi dalam ${minutesLeft} menit atau reset password di web.`,
          isLocked: true,
        },
        { status: 423 }
      );
    }

    const isValid = await comparePassword(password, user.passwordHash);
    if (!isValid) {
      const currentAttempts = (user.failedAttempts || 0) + 1;

      if (currentAttempts >= 5) {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedAttempts: currentAttempts,
            lockedUntil: new Date(Date.now() + 15 * 60 * 1000),
          },
        });
        return NextResponse.json(
          {
            error: "Anda salah memasukkan password 5 kali. Akun terkunci sementara 15 menit.",
            isLocked: true,
          },
          { status: 423 }
        );
      }

      await prisma.user.update({
        where: { id: user.id },
        data: { failedAttempts: currentAttempts },
      });

      return NextResponse.json(
        {
          error: `Email atau password salah. Sisa kesempatan: ${5 - currentAttempts} kali.`,
          isLocked: false,
        },
        { status: 401 }
      );
    }

    if (user.failedAttempts > 0 || user.lockedUntil) {
      await prisma.user.update({
        where: { id: user.id },
        data: { failedAttempts: 0, lockedUntil: null },
      });
    }

    const token = await signSession({
      userId: user.id,
      email: user.email,
      name: user.name,
    });

    return NextResponse.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    console.error("Mobile login error:", error);
    return NextResponse.json({ error: "Terjadi kesalahan server." }, { status: 500 });
  }
}
