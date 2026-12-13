import "@/lib/preferences.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initAutoHideScrollbars } from "@/lib/scrollbar.ts";
import { UiLabApp } from "./app.tsx";
import "./styles.css";

initAutoHideScrollbars();

const root = document.getElementById("root");
if (!root) throw new Error("找不到 #root 节点");

createRoot(root).render(
  <StrictMode>
    <UiLabApp />
  </StrictMode>,
);
