// The media components remain testable independently while Notes stops exposing them.
import {createRoot} from "react-dom/client";
import {BrowserRouter} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import LocalMedia from "../src/components/LocalMedia";
import "../src/styles/app.css";
import "../src/styles/quality.css";

createRoot(document.getElementById("root")!).render(
  <BrowserRouter><QueryClientProvider client={new QueryClient()}>
    <LocalMedia notes={[{id:"sample",title:"Meeting"}]}/>
    <LocalMedia target={{kind:"note",id:"sample"}}/>
  </QueryClientProvider></BrowserRouter>,
);
