import { Skeleton } from "@/components/ui/skeleton";
import { MediaLogsListSkeleton } from "@/components/skeletons/MediaLogsListSkeleton";

export function PublicProfileSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-8 overflow-x-hidden px-3.5 py-4 md:px-7 md:pb-12 md:pt-[18px]">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <Skeleton className="h-8 w-48 rounded-md md:h-10 md:w-64" />
        <Skeleton className="h-9 w-20 shrink-0 rounded-md" />
      </div>

      <section aria-hidden className="flex min-w-0 flex-col gap-4">
        <div className="flex gap-1.5">
          <Skeleton className="h-9 w-14 rounded-full" />
          <Skeleton className="h-9 w-14 rounded-full" />
        </div>
        <div className="flex min-w-0 gap-1.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-24 shrink-0 rounded-full" />
          ))}
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <Skeleton className="h-11 min-w-0 flex-1 rounded-full" />
          <Skeleton className="h-11 w-11 shrink-0 rounded-full md:w-28" />
        </div>
        <div className="md:hidden">
          <MediaLogsListSkeleton count={6} view="grid" />
        </div>
        <div className="hidden md:block">
          <MediaLogsListSkeleton count={6} view="list" />
        </div>
      </section>
    </div>
  );
}
