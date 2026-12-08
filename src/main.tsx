import axios from "axios";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { getOrCreateClientId } from "./services/clientId";
import { maybeRunStyleProbe } from "./utils/debugStyles";
import "./index.css";
import "./styles/asywl.css";

// 所有 service 共用同一个 axios 单例，统一注入设备标识
axios.defaults.headers.common["X-Client-Id"] = getOrCreateClientId();

createRoot(document.getElementById("root")!).render(<App />);
maybeRunStyleProbe();
