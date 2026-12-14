import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import outdent from "outdent"

export async function writeStaticFiles(plugins?: string[]) {
  const outDir = join(process.cwd(), ".medusa/client")

  await mkdir(outDir, { recursive: true })

  const promises = [
    writeCSSFile(outDir),
    writeEntryFile(outDir, plugins),
    writeHTMLFile(outDir),
  ]

  await Promise.all(promises)
}

async function writeCSSFile(outDir: string) {
  const css = outdent`
    @import "@medusajs/dashboard/css";

    @tailwind base;
    @tailwind components;
    @tailwind utilities;
  `

  await writeFile(join(outDir, "index.css"), css)
}

function getPluginName(index: number) {
  return `plugin${index}`
}

async function writeEntryFile(outDir: string, plugins?: string[]) {
  const entry = outdent`
    import App from "@medusajs/dashboard";
    import React from "react";
    import ReactDOM from "react-dom/client";
    import "./index.css";

    ${plugins
      ?.map((plugin, idx) => `import ${getPluginName(idx)} from "${plugin}"`)
      .join("\n")}

    let root = null

    if (!root) {
      root = ReactDOM.createRoot(document.getElementById("medusa"))
    }

    
    root.render(
      <React.StrictMode>
        <App plugins={[${plugins
          ?.map((_, idx) => getPluginName(idx))
          .join(", ")}]} />
      </React.StrictMode>
    )


    if (import.meta.hot) {
        import.meta.hot.accept()
    }
  `

  await writeFile(join(outDir, "entry.jsx"), entry)
}

async function writeHTMLFile(outDir: string) {
  const html = outdent`
    <!DOCTYPE html>
    <html>
        <head>
            <meta
                http-equiv="Content-Type"
                content="text/html; charset=UTF-8"
            />
            <meta
                name="viewport"
                content="width=device-width, initial-scale=1"
            />
            <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%20500%20500%27%3E%3Cpath%20fill%3D%27%235371e9%27%20d%3D%27M250%2C0C111.93%2C0%2C0%2C111.93%2C0%2C250c0%2C92.53%2C50.28%2C173.32%2C125%2C216.55v-216.55h0c0-69.22%2C56.16-125.02%2C125-125%2C60.44%2C0%2C110.83%2C42.91%2C122.45%2C99.92%2C1.37%2C6.77-.27%2C13.82-4.33%2C19.41-12.7%2C17.47-24.8%2C33.32-37.98%2C46.26-2.68%2C2.64-6.96-.52-5.3-3.9%2C5.44-11.07%2C8.49-23.52%2C8.49-36.69%2C0-47.12-39.12-85.12-86.65-83.27-45.84%2C1.66-82.33%2C41.61-79.91%2C87.41%2C2.13%2C44.14%2C38.67%2C79.17%2C83.23%2C79.19%2C55.8%2C0%2C87.18-33.31%2C118.6-75.59%2C1.99-2.67%2C6.27-1.12%2C6.01%2C2.19-5.05%2C64.41-58.95%2C115.07-124.62%2C115.07-30.47.1-60.66-11.47-83.32-31.82v142.57c26.06%2C9.22%2C54.11%2C14.25%2C83.33%2C14.25%2C138.07%2C0%2C250-111.93%2C250-250S388.07%2C0%2C250%2C0Z%27%2F%3E%3C%2Fsvg%3E" />
        </head>

        <body>
            <div id="medusa"></div>
            <script type="module" src="./entry.jsx"></script>
        </body>
    </html>
  `

  await writeFile(join(outDir, "index.html"), html)
}
