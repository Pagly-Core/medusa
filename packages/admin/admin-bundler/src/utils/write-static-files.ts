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
            <meta name="referrer" content="strict-origin" />
            <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%2030%2030%27%3E%3Crect%20width%3D%2730%27%20height%3D%2730%27%20rx%3D%276%27%20fill%3D%27%23D1E34A%27%2F%3E%3Cpath%20fill%3D%27%23132439%27%20d%3D%27M22.4766%2015.5958C22.1736%2019.4604%2018.9396%2022.4994%2014.9994%2022.5C13.1712%2022.506%2011.3598%2021.8118%2010.0002%2020.5908V31.1468C9.1266%2030.8378%208.2902%2031.4508%207.5%2030.993V15C7.5%2012.924%208.3424%2011.0484%209.7008%209.693C11.0592%208.3364%2012.9348%207.4994%2015%207.5C18.6264%207.5%2021.6498%2010.0746%2022.347%2013.4952C22.4298%2013.9014%2022.3308%2014.3244%2022.0872%2014.6592C21.3252%2015.708%2020.5992%2016.659%2019.809%2017.4354C19.6476%2017.5938%2019.3914%2017.4042%2019.491%2017.2014C19.8174%2016.5372%2020.0004%2015.7902%2020.0004%2014.9994C20.0004%2012.1722%2017.6526%209.8922%2014.8008%2010.0032C12.0504%2010.1028%209.861%2012.4998%2010.0062%2015.2484C10.134%2017.8968%2012.3264%2019.9986%2015%2019.9998C18.348%2019.9998%2020.2308%2018.0012%2022.116%2015.4644C22.2348%2015.3042%2022.4922%2015.3972%2022.4766%2015.5958Z%27%2F%3E%3C%2Fsvg%3E" />
        </head>

        <body>
            <div id="medusa"></div>
            <script type="module" src="./entry.jsx"></script>
        </body>
    </html>
  `

  await writeFile(join(outDir, "index.html"), html)
}
