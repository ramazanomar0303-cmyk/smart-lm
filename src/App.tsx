import { useEffect } from "react";
import { initSmartApp } from "./smartApp";

export default function App() {
  useEffect(() => {
    return initSmartApp();
  }, []);

  return <div id="smart-root" />;
}
