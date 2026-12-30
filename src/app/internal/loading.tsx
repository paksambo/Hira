import { Skeleton } from "@/components/ui/skeleton";

export default function InternalLoading() {
  return (
    <div className="min-h-dvh bg-[var(--hira-canvas)] p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <Skeleton className="h-10 w-60" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    </div>
  );
}
