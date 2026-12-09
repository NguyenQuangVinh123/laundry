"use server";

import { createSession, deleteSession, requireSession, verifyCredentials } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";

export async function loginAction(
  _prev: { error?: string } | null,
  formData: FormData
) {
  const username = (formData.get("username") as string)?.trim();
  const password = formData.get("password") as string;

  if (!username || !password) {
    return { error: "Vui lòng nhập tên đăng nhập và mật khẩu" };
  }

  const user = await verifyCredentials(username, password);
  if (!user) {
    return { error: "Sai tên đăng nhập hoặc mật khẩu" };
  }

  await createSession(user);
  redirect("/contacts");
}

export async function logoutAction() {
  await deleteSession();
  redirect("/login");
}

export async function changePasswordAction(
  _prev: { error?: string } | null,
  formData: FormData
) {
  const session = await requireSession();
  const currentPassword = (formData.get("currentPassword") as string) ?? "";
  const newPassword = (formData.get("newPassword") as string) ?? "";
  const confirmPassword = (formData.get("confirmPassword") as string) ?? "";

  if (!currentPassword || !newPassword || !confirmPassword) {
    return { error: "Vui lòng nhập đủ các ô mật khẩu" };
  }
  if (newPassword.length < 6) {
    return { error: "Mật khẩu mới phải từ 6 ký tự" };
  }
  if (newPassword !== confirmPassword) {
    return { error: "Mật khẩu mới không khớp" };
  }
  if (newPassword === currentPassword) {
    return { error: "Mật khẩu mới phải khác mật khẩu hiện tại" };
  }

  const user = await prisma.user.findUnique({ where: { id: session.id } });
  if (!user) {
    return { error: "Không tìm thấy tài khoản" };
  }

  const valid = await bcrypt.compare(currentPassword, user.password);
  if (!valid) {
    return { error: "Mật khẩu hiện tại không đúng" };
  }

  const hash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({
    where: { id: user.id },
    data: { password: hash },
  });

  await deleteSession();
  redirect("/login");
}
