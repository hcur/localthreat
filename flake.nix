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
          packageSet = pkgs.callPackage ./package-set.nix { src = ./.; };
        in
        {
          inherit (packageSet) client api app website desktop;
          default = packageSet.website;
        }
      );

      apps = forAllSystems (system: {
        default = {
          type = "app";
          program = "${self.packages.${system}.website}/bin/localthreat";
        };
        website = {
          type = "app";
          program = "${self.packages.${system}.website}/bin/localthreat";
        };
        app = {
          type = "app";
          program = "${self.packages.${system}.website}/bin/localthreat";
        };
        desktop = {
          type = "app";
          program = "${self.packages.${system}.desktop}/bin/localthreat";
        };
      });

      devShells = forAllSystems (system:
        let pkgs = import nixpkgs { inherit system; };
        in {
          default = pkgs.mkShell {
            packages = [
              pkgs.nodejs_24
              pkgs.typescript
            ];
          };
        });
    };
}
