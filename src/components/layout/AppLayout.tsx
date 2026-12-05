import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { BarChart3, BookOpen, History, ListChecks, ScanLine, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

const navItems = [
  { to: "/", label: "单词识别", icon: ScanLine, end: true },
  { to: "/history", label: "历史记录", icon: History, end: false },
  { to: "/wordbook", label: "生词本", icon: BookOpen, end: false },
  { to: "/learn", label: "单词学习", icon: Sparkles, end: false },
  { to: "/quiz", label: "单词测验", icon: ListChecks, end: false },
  { to: "/stats", label: "统计", icon: BarChart3, end: false },
];

export function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-2 px-3 pb-2 pt-3 sm:gap-3 sm:px-4 sm:pb-3 sm:pt-[27px]">
          <NavLink
            to="/"
            className="flex shrink-0 items-center justify-center gap-2 text-[24px] font-semibold tracking-tight sm:text-[32px]"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-[22px] text-primary-foreground sm:h-11 sm:w-11 sm:text-[32px]">
              A
            </span>
            <span>AsyWL</span>
            <span className="hidden text-[21px] font-normal text-muted-foreground md:inline">
              AsyWordLearning
            </span>
            <span className="hidden text-[21px] font-normal text-muted-foreground sm:inline">
              · 忆廿
            </span>
          </NavLink>
          <nav className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-2">
            {navItems.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    "flex h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-[17px] font-medium transition-colors sm:h-[60px] sm:shrink-0 sm:gap-2 sm:px-4 sm:text-[21px] md:h-[77px] md:px-5 md:text-[32px]",
                    isActive
                      ? "bg-secondary text-secondary-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0 sm:h-6 sm:w-6 md:h-8 md:w-8" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}
