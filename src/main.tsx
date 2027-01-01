import { captureReferral } from "./lib/referral";
import "@fontsource-variable/archivo/wght.css";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

captureReferral();
createRoot(document.getElementById("root")!).render(<App />);
