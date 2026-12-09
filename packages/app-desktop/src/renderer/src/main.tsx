import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { App } from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider delay={400}>
      <Toaster timeout={3200}>
        <App />
      </Toaster>
    </TooltipProvider>
  </StrictMode>,
);
