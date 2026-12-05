import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { includesRecord, largestTransaction } from "../lib/derive";
import { useState } from "react";
import { Card, CardHead, Empty, ErrorBox, PageHead, Seg, Skeleton } from "../components/ui";
import { MonthNavigation, useHistoryMonth } from "../components/MonthNavigation";
import { Heatmap } from "../components/charts";
import { AxisBars, AxisLineChart } from "../components/InteractiveCharts";
import { useHabits, useInsights } from "../hooks/data";
import { compact, isoDate, money, num, shortDate } from "../lib/format";

export default function Analytics() {
  const [range, setRange] = useWorkspaceState<"1" | "7" | "30" | "90" | "365">("range", "30");
  const period = useHistoryMonth();
  const days = range === "30" && period.offset > 0 ? period.end.getDate() : Number(range);
  const data = useInsights(days, period.offset > 0 ? isoDate(period.end) : undefined);
  const habits = useHabits();
  const s = data.data?.series ?? [];
  const labels = s.map((d) => shortDate(d.day + "T00:00"));
  const dates = s.map((d) => d.day);
  const dayTicks = dates.map((date) => String(Number(date.slice(-2))));
  const monthCaption = (from = 0) => {
    const formatter = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
    const first = formatter.format(new Date(dates[from < 0 ? Math.max(0, dates.length + from) : from] + "T00:00"));
    const last = formatter.format(new Date(dates[dates.length - 1] + "T00:00"));
    return first === last ? first : `${first} – ${last}`;
  };
  const sum = (f: (d: (typeof s)[number]) => number) => s.reduce((a, d) => a + f(d), 0);
  const completed = sum((d) => d.tasks_completed), created = sum((d) => d.tasks_created);
  const income = sum((d) => num(d.income)), expenses = sum((d) => num(d.expenses));
  const projectsCreated = sum((d) => d.projects_created ?? 0);
  const eventsCount = sum((d) => d.events_count ?? 0);
  const notesCreated = sum((d) => d.notes_created ?? 0);
  const avgConsistency = habits.data?.length ? Math.round(habits.data.reduce((a, h) => a + h.consistency_30d, 0) / habits.data.length) : 0;
  const total = Math.max(1, habits.data?.length ?? 1);
  const heat = s.slice(-42);

  return (
    <>
      <PageHead title="Analytics" sub="How your time, habits and money are trending"><Seg value={range} options={[["1", "Day"], ["7", "Week"], ["30", "Month"], ["90", "Quarter"], ["365", "Year"]]} onChange={setRange} /></PageHead>
      <Card><MonthNavigation month={period} context="analytics" /></Card>
      {data.isError ? <ErrorBox error={data.error} retry={() => void data.refetch()} /> : habits.isError ? <ErrorBox error={habits.error} retry={() => void habits.refetch()} /> : (
        <div className="g">
          <Card tone="butter" className="s3"><div className="mono">Tasks completed</div><div className="big">{data.isLoading ? "—" : completed}</div></Card>
          <Card tone="mint" className="s3"><div className="mono">Tasks created</div><div className="big">{data.isLoading ? "—" : created}</div></Card>
          <Card tone="sky" className="s3"><div className="mono">Habit consistency</div><div className="big">{habits.isLoading ? "—" : `${avgConsistency}%`}</div></Card>
          <Card tone="blush" className="s3"><div className="mono">Net cash</div><div className="big" style={{ fontSize: 24 }}>{data.isLoading ? "—" : money(income - expenses)}</div></Card>
          <Card className="s8 analytics-chart-card"><CardHead mono="Output" title="Created vs completed" />{data.isLoading ? <Skeleton rows={5} /> : s.length ? <AxisLineChart height={280} labels={labels} tickLabels={dayTicks} xLabel={monthCaption()} yLabel="Tasks" series={[{ name: "Tasks completed", values: s.map((d) => d.tasks_completed), details: s.map(d => includesRecord(d.completed_task)), color: "var(--acc)" }, { name: "Tasks created", values: s.map((d) => d.tasks_created), details: s.map(d => includesRecord(d.created_task)), color: "var(--amber)" }]} /> : <Empty title="No task activity yet" hint="Task trends appear here after you start recording work." />}</Card>
          <Card className="s4 analytics-chart-card analytics-heat-card"><CardHead mono="Habits" title="Daily check-ins" />{data.isLoading ? <Skeleton /> : s.length ? <div className="analytics-heat-wrap"><Heatmap cells={heat.map((d) => (d.habits_done === 0 ? 0 : Math.min(4, Math.ceil((d.habits_done / total) * 4))))} startWeekday={new Date(heat[0].day + "T00:00").getDay()} values={heat.map(d => d.habits_done)} tips={heat.map((d) => `${shortDate(d.day + "T00:00")}\n${d.habits_done} done`)} /></div> : <Empty title="No habit activity yet" hint="Check in to a habit to build your activity map." />}</Card>
          <Card className="s6 analytics-chart-card analytics-money-card"><CardHead mono="Money" title="Income vs expenses" />{data.isLoading ? <Skeleton /> : s.length ? <AxisLineChart height={280} labels={labels} tickLabels={dayTicks} xLabel={monthCaption()} yLabel="Amount" format={money} axisFormat={compact} series={[{ name: "Income", values: s.map((d) => num(d.income)), details: s.map(d => largestTransaction(d, "income")), color: "var(--green)" }, { name: "Expenses", values: s.map((d) => num(d.expenses)), details: s.map(d => largestTransaction(d, "expense")), color: "var(--rose)" }]} /> : <Empty title="No finance data yet" hint="Record income and expenses to see the trend." />}</Card>
          <Card className="s6 habit-bars analytics-chart-card"><CardHead mono="Habits" title="Completions per day" />{data.isLoading ? <Skeleton /> : s.length ? <AxisBars labels={labels.slice(-14)} tickLabels={dayTicks.slice(-14)} values={s.slice(-14).map((d) => d.habits_done)} details={s.slice(-14).map(d => includesRecord(d.completed_habit))} color="var(--amber)" height={280} xLabel={monthCaption(-14)} yLabel="Habit completions" /> : <Empty title="No habit check-ins yet" hint="Daily check-ins will appear here." />}</Card>
          <Card className="s4 metric-trend-card"><CardHead mono="Projects" title="Projects created" /><div className="big">{data.isLoading ? "—" : projectsCreated}</div>{s.length > 0 && <AxisLineChart height={170} labels={labels.slice(-30)} tickLabels={dayTicks.slice(-30)} xLabel={monthCaption(-30)} yLabel="Projects" series={[{ name: "Projects created", values: s.slice(-30).map((d) => d.projects_created ?? 0), details: s.slice(-30).map(d => includesRecord(d.created_project)), color: "var(--violet)" }]} />}</Card>
          <Card className="s4 metric-trend-card"><CardHead mono="Events" title="Events scheduled" /><div className="big">{data.isLoading ? "—" : eventsCount}</div>{s.length > 0 && <AxisLineChart height={170} labels={labels.slice(-30)} tickLabels={dayTicks.slice(-30)} xLabel={monthCaption(-30)} yLabel="Events" series={[{ name: "Events scheduled", values: s.slice(-30).map((d) => d.events_count ?? 0), details: s.slice(-30).map(d => includesRecord(d.scheduled_event)), color: "var(--blue)" }]} />}</Card>
          <Card className="s4 metric-trend-card"><CardHead mono="Notes" title="Pages created" /><div className="big">{data.isLoading ? "—" : notesCreated}</div>{s.length > 0 && <AxisLineChart height={170} labels={labels.slice(-30)} tickLabels={dayTicks.slice(-30)} xLabel={monthCaption(-30)} yLabel="Pages" series={[{ name: "Pages created", values: s.slice(-30).map((d) => d.notes_created ?? 0), details: s.slice(-30).map(d => includesRecord(d.created_note)), color: "var(--rose)" }]} />}</Card>
        </div>
      )}
    </>
  );
}
