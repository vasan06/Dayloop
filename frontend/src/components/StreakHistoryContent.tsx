import { useStreakOverview } from "../hooks/data";
import StreakTimeline from "./StreakTimeline";

export default function StreakHistoryContent() {
  const overview = useStreakOverview();
  if (overview.isError && !overview.data) return <div role="alert">Could not load streaks. <button className="btn" onClick={() => void overview.refetch()}>Retry</button></div>;
  if (overview.isLoading) return <p role="status">Loading streaks…</p>;
  return <StreakTimeline events={overview.data?.events ?? []} habits={overview.data?.habits ?? []}
    combined={overview.data?.combined?.current ?? 0} longest={overview.data?.longest ?? 0} today={overview.data?.today} />;
}

export function StreakHistoryPage() {
  return <section aria-labelledby="streak-history-heading" className="streak-history-page">
    <h1 id="streak-history-heading">Streak history</h1>
    <StreakHistoryContent />
  </section>;
}
