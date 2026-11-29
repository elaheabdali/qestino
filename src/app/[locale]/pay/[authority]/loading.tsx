import { LoginSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <main className="flex justify-center px-4 py-14">
      <LoginSkeleton />
    </main>
  );
}
