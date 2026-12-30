{ pkgs, src ? ./. }:

let
  client = pkgs.buildNpmPackage {
    pname = "localthreat-client";
    version = "0.1.0";
    src = pkgs.runCommand "localthreat-client-src" { } ''
      mkdir -p "$out"
      cp -r ${src}/client/. "$out/"
    '';
    npmDepsHash = "sha256-zqocytHTiVLCc0jGrLQEGNJJt2JtY6k18C6/tzRGGso=";
    npmBuildScript = "build";
    env.VITE_API_URL = "";
    installPhase = ''
      mkdir -p "$out/share/localthreat"
      cp -r dist/. "$out/share/localthreat/"
    '';
  };

  api = pkgs.buildNpmPackage {
    pname = "localthreat-api";
    version = "0.1.0";
    src = pkgs.runCommand "localthreat-api-src" { } ''
      mkdir -p "$out"
      cp -r ${src}/api/. "$out/"
    '';
    npmDepsHash = "sha256-Mp81VBJzahuC9l22BwFuj7UDhtT/5sb4BrRUgTyACL4=";
    dontNpmBuild = true;
    installPhase = ''
      mkdir -p "$out/lib/localthreat-api"
      cp -r src package.json node_modules "$out/lib/localthreat-api/"
      mkdir -p "$out/bin"
      cat > "$out/bin/localthreat-api" <<'EOF'
      #!/bin/sh
      exec ${pkgs.nodejs_24}/bin/node --experimental-strip-types "$out/lib/localthreat-api/src/index.ts"
      EOF
      substituteInPlace "$out/bin/localthreat-api" --replace-fail '$out' "$out"
      chmod +x "$out/bin/localthreat-api"
    '';
  };

  app = pkgs.writeShellApplication {
    name = "localthreat";
    runtimeInputs = [ pkgs.nodejs_24 ];
    text =
      let
        server = pkgs.writeText "localthreat-server.mjs" ''
          import { createServer, request as proxyRequest } from "node:http";
          import { readFile, stat } from "node:fs/promises";
          import { spawn } from "node:child_process";
          import { extname, join, normalize } from "node:path";

          const port = Number(process.env.LOCALTHREAT_PORT ?? 8080);
          const webRoot = ${builtins.toJSON "${client}/share/localthreat"};
          const apiProcess = spawn(${builtins.toJSON "${api}/bin/localthreat-api"}, {
            cwd: process.env.LOCALTHREAT_STORAGE,
            stdio: "inherit",
          });

          const mimeTypes = {
            ".html": "text/html",
            ".js": "text/javascript",
            ".css": "text/css",
            ".svg": "image/svg+xml",
            ".png": "image/png",
            ".ico": "image/x-icon",
          };

          const server = createServer(async (req, res) => {
            if (req.url?.startsWith("/v1/")) {
              const proxy = proxyRequest({
                hostname: "127.0.0.1",
                port: 38451,
                path: req.url,
                method: req.method,
                headers: req.headers,
              }, (proxyResponse) => {
                res.writeHead(proxyResponse.statusCode ?? 502, proxyResponse.headers);
                proxyResponse.pipe(res);
              });
              proxy.on("error", (error) => {
                res.writeHead(502, { "Content-Type": "text/plain" });
                res.end(`API unavailable: ''${error.message}`);
              });
              req.pipe(proxy);
              return;
            }

            const pathname = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname));
            let file = join(webRoot, pathname === "/" ? "index.html" : pathname.replace(/^\/+/, ""));

            try {
              if (!(await stat(file)).isFile()) throw new Error("Not a file");
            } catch {
              file = join(webRoot, "index.html");
            }

            try {
              const body = await readFile(file);
              res.writeHead(200, {
                "Content-Type": mimeTypes[extname(file)] ?? "application/octet-stream",
              });
              res.end(body);
            } catch {
              res.writeHead(404);
              res.end("Not found");
            }
          });

          server.listen(port, "127.0.0.1", () => {
            console.log(`localthreat listening at http://127.0.0.1:''${port}`);
          });

          const shutdown = () => {
            server.close();
            apiProcess.kill("SIGTERM");
            process.exit();
          };
          process.on("SIGINT", shutdown);
          process.on("SIGTERM", shutdown);
        '';
      in ''
        storage_dir="''${LOCALTHREAT_STORAGE:-''${XDG_DATA_HOME:-$HOME/.local/share}/localthreat}"
        mkdir -p "$storage_dir"
        mkdir -p "$storage_dir/storage"
        export LOCALTHREAT_STORAGE="$storage_dir"
        exec node ${server}
      '';
  };
  website = app;

  iconPng = pkgs.runCommand "localthreat-icon.png" {
    nativeBuildInputs = [ pkgs.imagemagick ];
  } ''
    magick ${src}/client/public/icon.svg -background none -resize 256x256 "$out"
  '';

  desktop = let
    launcher = pkgs.writeShellApplication {
      name = "localthreat";
      runtimeInputs = [ pkgs.electron app ];
      text = ''
        storage_dir="''${LOCALTHREAT_STORAGE:-''${XDG_DATA_HOME:-$HOME/.local/share}/localthreat}"
        mkdir -p "$storage_dir"
        export LOCALTHREAT_STORAGE="$storage_dir"
        exec electron ${pkgs.writeText "localthreat-electron.cjs" ''
          const { app, BrowserWindow, shell } = require("electron");
          const net = require("node:net");
          const { spawn } = require("node:child_process");

          app.commandLine.appendSwitch("no-sandbox");
          app.commandLine.appendSwitch("disable-dev-shm-usage");
          app.commandLine.appendSwitch("disable-features", "WaylandWpColorManagerV1");

          function availablePort() {
            return new Promise((resolve, reject) => {
              const socket = net.createServer();
              socket.once("error", reject);
              socket.listen(0, "127.0.0.1", () => {
                const address = socket.address();
                socket.close(() => resolve(address.port));
              });
            });
          }

          async function waitForServer(url) {
            for (let attempt = 0; attempt < 100; attempt++) {
              try {
                const response = await fetch(url);
                if (response.ok) return;
              } catch {}
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
            throw new Error(`Local server did not start: ''${url}`);
          }

          app.whenReady().then(async () => {
            const port = await availablePort();
            const url = `http://127.0.0.1:''${port}`;
            const server = spawn(${builtins.toJSON "${app}/bin/localthreat"}, [], {
              env: { ...process.env, LOCALTHREAT_PORT: String(port) },
              stdio: "inherit",
            });

            try {
              await waitForServer(url);
            } catch (error) {
              server.kill("SIGTERM");
              app.quit();
              throw error;
            }

            const window = new BrowserWindow({
              width: 1280,
              height: 800,
              icon: ${builtins.toJSON "${iconPng}"},
              autoHideMenuBar: true,
              title: "localthreat",
              webPreferences: {
                contextIsolation: true,
                nodeIntegration: false,
              },
            });

            const appOrigin = new URL(url).origin;
            window.webContents.setWindowOpenHandler(({ url: target }) => {
              shell.openExternal(target).catch((error) => {
                console.error("Failed to open external URL:", error);
              });
              return { action: "deny" };
            });
            window.webContents.on("will-navigate", (event, target) => {
              if (new URL(target).origin !== appOrigin) {
                event.preventDefault();
                shell.openExternal(target).catch((error) => {
                  console.error("Failed to open external URL:", error);
                });
              }
            });

            window.loadURL(url);
            window.on("closed", () => server.kill("SIGTERM"));
          });

          app.on("window-all-closed", () => app.quit());
        ''}
      '';
    };

    desktopItem = pkgs.makeDesktopItem {
      name = "localthreat";
      desktopName = "localthreat";
      comment = "Identify friend from foe in EVE Online";
      exec = "localthreat";
      icon = "localthreat";
      categories = [ "Utility" ];
      terminal = false;
    };
  in pkgs.symlinkJoin {
    name = "localthreat-desktop";
    paths = [
      launcher
      desktopItem
      (pkgs.runCommand "localthreat-icon" { } ''
        mkdir -p "$out/share/icons/hicolor/scalable/apps"
        mkdir -p "$out/share/icons/hicolor/256x256/apps"
        cp ${src}/client/public/icon.svg "$out/share/icons/hicolor/scalable/apps/localthreat.svg"
        cp ${iconPng} "$out/share/icons/hicolor/256x256/apps/localthreat.png"
      '')
    ];
  };
in
{
  inherit client api app website desktop;
  default = website;
}
