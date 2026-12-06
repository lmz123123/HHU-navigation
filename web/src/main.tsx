import "antd/dist/reset.css";
import "leaflet/dist/leaflet.css";
import "./styles/app.css";

import { App as AntApp, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { app_root } from "./app";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ConfigProvider locale={zhCN} theme={{ token: { colorPrimary: "#0f766e", borderRadius: 8 } }}>
      <AntApp>
        <app_root.view />
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
);
