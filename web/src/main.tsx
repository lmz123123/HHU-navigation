import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { app_root } from "./app";
import "./styles/app.css";

const mount_node = document.getElementById("root");
if (mount_node === null) {
  throw new Error("未找到页面挂载节点 #root");
}

createRoot(mount_node).render(
  <StrictMode>
    <app_root.view />
  </StrictMode>,
);
