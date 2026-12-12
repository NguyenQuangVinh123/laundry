import ChangePasswordForm from "@/components/change-password-form";
import { requireSession } from "@/lib/auth";
import Link from "next/link";

export default async function ChangePasswordPage() {
  const session = await requireSession();

  return (
    <div className="mx-auto mt-8 max-w-sm px-4">
      <Link href="/contacts" className="text-sm text-gray-500 hover:text-pink-600">
        ← Quay lại
      </Link>
      <h1 className="mt-3 mb-1 text-xl font-bold text-gray-800">Đổi mật khẩu</h1>
      <p className="mb-5 text-sm text-gray-500">{session.username}</p>
      <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <ChangePasswordForm />
      </div>
    </div>
  );
}
