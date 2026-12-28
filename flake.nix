{
  description = "localthreat";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      supportedSystems = [ "x86_64-linux" "aarch64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs supportedSystems;
    in
    {
      packages = forAllSystems (system:
        let
          pkgs = import nixpkgs { inherit system; };
        in
        {
          client = pkgs.buildNpmPackage {
            pname = "localthreat-client";
            version = "0.1.0";
            src = pkgs.runCommand "localthreat-client-src" { } ''
              mkdir -p "$out"
              cp -r ${./client}/. "$out/"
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
              cp -r ${./api}/. "$out/"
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
                  const webRoot = ${builtins.toJSON "${self.packages.${system}.client}/share/localthreat"};
                  const apiProcess = spawn(${builtins.toJSON "${self.packages.${system}.api}/bin/localthreat-api"}, {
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
                        port: 3000,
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

          default = self.packages.${system}.app;
        });

      apps = forAllSystems (system: {
        default = {
          type = "app";
          program = "${self.packages.${system}.app}/bin/localthreat";
        };
      });

      devShells = forAllSystems (system:
        let pkgs = import nixpkgs { inherit system; };
        in {
          default = pkgs.mkShell {
            packages = [
              pkgs.nodejs_24
              pkgs.nodePackages.typescript
              pkgs.npm
            ];
          };
        });
    };
}
