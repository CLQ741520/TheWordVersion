import React from "react";
import { Navigate, Route, BrowserRouter as Router, Routes, useLocation } from "react-router-dom";

import { AppShell } from "@/components/layout/AppShell";
import { Toaster } from "@/components/ui/sonner";
import { UpdateProvider } from "@/contexts/UpdateContext";
import { routes } from "./routes";

/** 旧「复习」路由兼容：跳到新的「单词学习」，原错词模式映射到专项复习 */
function ReviewRedirect() {
  const { search } = useLocation();
  // 保留其他参数（如桌面版注入的 asywl-client-id），只转换 mode
  const params = new URLSearchParams(search);
  const isWrong = params.get("mode") === "wrong";
  params.delete("mode");
  if (isWrong) params.set("mode", "special");
  const query = params.toString();
  return <Navigate to={query ? `/learn?${query}` : "/learn"} replace />;
}

const App: React.FC = () => {
  return (
    <Router>
      <UpdateProvider>
        <AppShell>
          <Routes>
            {routes.map((route, index) => (
              <Route key={index} path={route.path} element={route.element} />
            ))}
            <Route path="/review" element={<ReviewRedirect />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </UpdateProvider>
      <Toaster />
    </Router>
  );
};

export default App;
