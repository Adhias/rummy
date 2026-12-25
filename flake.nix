{
  description = "Points Rummy score sheet";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      packages = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          nodejs = pkgs.nodejs_22;
          buildNpmPackage = pkgs.buildNpmPackage.override { inherit nodejs; };
          points-rummy = buildNpmPackage {
            pname = "points-rummy";
            version = (nixpkgs.lib.importJSON ./package.json).version;

            src = ./.;

            npmDepsHash = "sha256-nP79KxqFkSX408emsfpaUL6gnDJBwGo5BHXN3MQnMMU=";

            nativeBuildInputs = with pkgs; [
              makeBinaryWrapper
            ];

            installPhase = ''
              runHook preInstall

              mkdir -p $out/share/points-rummy
              cp -r .next/standalone/. $out/share/points-rummy
              mkdir -p $out/share/points-rummy/.next
              cp -r .next/static $out/share/points-rummy/.next/static
              if [ -d public ]; then
                cp -r public $out/share/points-rummy/public
              fi
              rm -rf $out/share/points-rummy/node_modules/sharp $out/share/points-rummy/node_modules/@img

              makeWrapper ${nodejs}/bin/node $out/bin/points-rummy \
                --add-flags $out/share/points-rummy/server.js

              runHook postInstall
            '';

            meta = {
              description = "Phone-friendly score sheet for Points Rummy";
              homepage = "https://github.com/Adhias/rummy";
              mainProgram = "points-rummy";
              platforms = nixpkgs.lib.platforms.linux;
            };
          };
        in
        {
          inherit points-rummy;
          default = points-rummy;
        }
      );

      devShells = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = pkgs.mkShell {
            packages = [
              pkgs.nodejs_22
            ];
          };
        }
      );
    };
}
