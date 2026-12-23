<p align="center">
  <img src="assets/logo.png" alt="Logotipo de ByteForest" width="112">
</p>

<h1 align="center">ByteForest</h1>

<p align="center">Analizador de espacio en disco sin conexión para Windows y macOS, escrito en Rust con interfaz de escritorio y CLI.</p>

<p align="center">
  <a href="https://github.com/ErnarIT12/ByteForest/actions/workflows/ci.yml"><img alt="Estado de CI" src="https://img.shields.io/github/actions/workflow/status/ErnarIT12/ByteForest/ci.yml?branch=main&style=flat-square&label=CI"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Última versión" src="https://img.shields.io/github/v/release/ErnarIT12/ByteForest?include_prereleases&style=flat-square&label=release"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Descargas totales" src="https://img.shields.io/github/downloads/ErnarIT12/ByteForest/total?style=flat-square&label=downloads"></a>
  <a href="#licencia"><img alt="Licencia: MIT OR Apache-2.0" src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue?style=flat-square"></a>
  <img alt="Plataformas: Windows y macOS" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-555555?style=flat-square">
</p>

<p align="center">
  <a href="#descarga">Descarga</a> ·
  <a href="#características">Características</a> ·
  <a href="#cli">CLI</a> ·
  <a href="#compilar-desde-el-código-fuente">Compilar desde el código fuente</a> ·
  <a href="#contribuir">Contribuir</a>
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.kk.md">Қазақша</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.ja.md">日本語</a>
</p>

![Mapa de disco de ByteForest con treemap, árbol de carpetas y detalles de selección en el tema Graphite](docs/screenshots/disk-map-treemap-graphite.png)

*Las capturas utilizan datos de demostración ficticios.*

## Por qué ByteForest

Averiguar qué ocupa un disco resulta lento cuando un analizador recorre carpeta por carpeta cientos de miles de archivos. En volúmenes NTFS de Windows con permisos de administrador, ByteForest lee directamente la Master File Table (MFT) y recurre a la lectura registro por registro o a un recorrido paralelo de directorios cuando es necesario.

Las vistas interactivas de treemap y sunburst se mantienen sincronizadas con el árbol de carpetas, y **Cleanup** sugiere cachés, resultados de compilación y otras cosas que puedes quitar. Lo que selecciones pasa a la Papelera solo tras confirmar. Las instantáneas automáticas `.bfsnap` registran cambios en el tiempo, con todo ejecutándose sin conexión en tu equipo.

### Rendimiento

| Análisis | Modo | Entradas | Tiempo |
| --- | --- | --- | --- |
| `C:` en un PC con Windows 11 | MFT (registro a registro), con permisos de administrador | ~1,25 millones | ~2,2 s |
| Runner de GitHub Actions | MFT | ~1,2 millones de archivos | 11,6 s |
| Runner de GitHub Actions | Recorrido de directorios | ~1,2 millones de archivos | 541 s |

Son cifras de máquinas concretas, no un benchmark formal. Mide tus propios volúmenes con `byteforest bench C: --runs 3`.

## Características

### Análisis

- **Unidades y carpetas**: Analiza una unidad desde **Overview** o la barra lateral, elige una carpeta con **Choose folder…** o suéltala sobre la ventana (en Windows, si ByteForest no se ejecuta como administrador). Durante el análisis se ve cuánto lleva, y si una ubicación no se puede leer, se indica el motivo.
- **Lectura NTFS MFT (Windows)**: Lee la MFT directamente en bloques con permisos elevados y pasa a lectura registro por registro si el acceso directo al volumen está bloqueado.
- **Recorrido paralelo de directorios**: Se usa automáticamente sin permisos de administrador, en volúmenes no NTFS y en macOS.
- **Controles de elevación (Windows)**: **Fast scan (admin)** reinicia con permisos elevados y reanuda el análisis; **Always run as administrator** está disponible en Ajustes.
- **Exclusiones del análisis**: Omite nombres, comodines (`*`, `?`, como `node_modules` o `*.tmp`) o rutas absolutas concretas, mostrando el total excluido en la barra de estado.

### Visualización

- **Treemap y Sunburst**: Alterna entre un treemap squarified y un gráfico sunburst de 6 anillos. La rueda del ratón acerca y aleja, un doble clic abre carpetas, **Back** y **Forward** recorren lo ya visto, y hay migas de pan, información emergente y navegación por teclado.
- **Árbol e inspector sincronizados**: La selección se mantiene sincronizada entre el árbol, el mapa y el panel de detalles (tamaño, tamaño asignado estimado, porcentaje, número de archivos y carpetas, fecha y desglose por tipo).
- **Modos de color e informes**: Colorea ambos mapas por **Folders**, **File types** o **Age** (cuánto tiempo llevan los archivos sin cambios); un clic en una entrada de la leyenda destaca solo ese tipo o esa antigüedad. Exporta cualquier carpeta a CSV o JSON con **Export report…**.

| Antigüedad de los archivos en Graphite | Sunburst en Silver |
| --- | --- |
| ![Treemap de ByteForest coloreado por la antigüedad de los archivos, con su leyenda, en el tema Graphite](docs/screenshots/disk-map-age-graphite.png) | ![Gráfico sunburst, árbol de carpetas y detalles de selección de ByteForest en el tema Silver](docs/screenshots/disk-map-sunburst-silver.png) |

### Búsqueda y limpieza

- **Búsqueda**: `Ctrl+K` (`⌘K` en Mac) encuentra desde un solo campo vistas, acciones, ubicaciones y los archivos y carpetas del análisis. `F1` muestra todos los atajos de teclado.
- **Archivos y carpetas grandes**: Filtra por nombre, extensión, tipo, tamaño o antigüedad (sin cambios desde hace seis meses hasta cinco años) y ordena todos los resultados por nombre, fecha o tamaño. **Folders** también encuentra `Cache folders`, `node_modules`, `target` y `.venv`.
- **Buscador de duplicados exactos**: Abre **Duplicates** o **Find duplicates here** en cualquier carpeta para verificar coincidencias exactas con BLAKE3; la búsqueda sigue mientras usas otras vistas. Elige **Keep oldest**, **Keep newest** o **Keep shortest path** para un grupo o para todos. La copia que se queda aparece marcada como **Kept**.
- **Sugerencias de limpieza**: **Cleanup** muestra cachés, resultados de compilación, descargas sin terminar, instaladores antiguos, modelos de IA y más, desde lo seguro hasta lo que conviene pensar. Nada viene seleccionado de antemano.
- **Limpieza en cola (Cleanup)**: Pon elementos en cola desde cualquier vista (`Delete` o clic derecho), revisa en **Cleanup** las rutas, el tamaño total y el espacio que quedará libre, y muévelos a la Papelera de una sola vez. De forma predeterminada se pide confirmación. Justo antes de mover, ByteForest comprueba que cada ruta siga llevando al elemento analizado.

![Cleanup de ByteForest con sugerencias, elementos seleccionados y el espacio que liberarán en el tema Graphite](docs/screenshots/cleanup-graphite.png)

| Archivos grandes con filtros | Duplicados verificados con BLAKE3 |
| --- | --- |
| ![Tabla de archivos grandes con filtros y tipos en Graphite](docs/screenshots/largest-files-graphite.png) | ![Buscador de duplicados con grupos BLAKE3 en Graphite](docs/screenshots/duplicates-graphite.png) |

### Comparación en el tiempo

- **Instantáneas y Changes**: Guarda un análisis en `.bfsnap` y compáralo con uno posterior para ver el cambio neto y todo lo que creció, se redujo, es nuevo o desapareció, empezando por los cambios más grandes (**Changes**).
- **Resaltado de diferencias en mapas**: Treemap y sunburst perfilan elementos crecidos (continua), nuevos (punteada) y reducidos (discontinua) con etiquetas de variación.
- **Historial de análisis**: **Scan history** enumera los análisis de cada ubicación con su tamaño, lo que cambió desde el anterior y un gráfico en el tiempo.
- **Instantáneas automáticas**: Los análisis completados se guardan en segundo plano (las últimas 10 de cada ubicación por defecto; 0 a 50 u **Off** en Ajustes) y se reabren en solo lectura desde **Scan history** sin volver a analizar.

![Scan history de ByteForest con un gráfico del tamaño de una carpeta y sus análisis en el tema Silver](docs/screenshots/scan-history-silver.png)

### Resumen del sistema

- **Recursos en vivo**: **Overview** muestra el uso de CPU y memoria junto a un anillo de capacidad y un botón **Scan** para cada unidad. El arco ocupado cambia a ámbar al llegar al 90% de capacidad.
- **Gráfico Load**: Sigue la línea continua de CPU y la línea discontinua de memoria durante los últimos 60 segundos; la leyenda muestra ambas lecturas actuales.
- **Top apps agrupadas**: Agrupa procesos de un mismo ejecutable con su recuento de procesos (`×24`), memoria sumada y % de CPU; haz clic para ver hasta 10 procesos y alterna la ordenación **Memory** / **CPU**.
- **Muestreo solo cuando está visible**: Consulta un muestreador `sysinfo` reutilizable en Rust cada 2 segundos solo mientras **Overview** está abierto y la ventana es visible.

| Overview en Graphite (orden por memoria) | Overview en Silver (orden por CPU, grupo expandido) |
| --- | --- |
| ![Panel Overview de ByteForest en Graphite con gráfico Load y Top apps agrupadas](docs/screenshots/overview-graphite.png) | ![Panel Overview de ByteForest en Silver ordenado por CPU con un grupo de procesos expandido](docs/screenshots/overview-cpu-silver.png) |

### Interfaz de línea de comandos

- **Operaciones automatizables**: Lista unidades, analiza con exclusiones, exporta CSV/JSON, guarda y compara instantáneas `.bfsnap`, busca duplicados BLAKE3, enumera con `byteforest suggest` lo que se puede quitar y mide tiempos con `byteforest bench`. Ver [CLI](#cli).

### Temas y privacidad sin conexión

- **Temas Graphite y Silver**: Incluye **Graphite** (oscuro, predeterminado), **Silver** (claro) y seguimiento del tema del sistema, contraste WCAG AA, temas de contraste de Windows, cifras tabulares y movimiento reducido.
- En **Configuración** puedes ajustar la apariencia, las opciones de escaneo predeterminadas, el número de instantáneas que se conservan, la frecuencia de actualización del resumen y la confirmación antes de limpiar.
- **Totalmente sin conexión**: Sin telemetría, cuentas ni comprobación de actualizaciones; la Content Security Policy solo permite IPC local con Rust.
- **Rutas de almacenamiento local**:
  - Ajustes: `%APPDATA%\ByteForest\settings.json` (Windows) · `~/Library/Application Support/ByteForest/settings.json` (macOS)
  - Registros: `%LOCALAPPDATA%\ByteForest\logs` (Windows) · `~/Library/Logs/ByteForest/logs` (macOS)
  - Instantáneas automáticas e historial de análisis: `%LOCALAPPDATA%\dev.byteforest.app\snapshots` (Windows) · `~/Library/Application Support/dev.byteforest.app/snapshots` (macOS)

## Descarga

Descarga los archivos de la última versión en [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases).

| Plataforma | Arquitectura | Archivo | Paquete |
| --- | --- | --- | --- |
| Windows 10/11 | x64 | `ByteForest_<version>_x64-setup.exe` | Instalador NSIS (Program Files, todos los usuarios) |
| Windows 10/11 | x64 | `ByteForest_<version>_x64_en-US.msi` | Instalador MSI (Program Files, todos los usuarios) |
| Windows 10/11 | x64 | `byteforest-cli-v<version>-x64.zip` | CLI portátil `byteforest.exe` |
| macOS 15+ (beta) | Apple Silicon e Intel | `ByteForest_<version>_universal.dmg` | Imagen de disco universal (`ByteForest.app`) |

Cada versión incluye un archivo `SHA256SUMS.txt` para verificar las descargas:

```powershell
# Windows (PowerShell)
Get-FileHash <file> -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 <file>
```

### Notas para Windows

- Requiere Windows 10/11 x64 y WebView2 (preinstalado en Windows 11; el instalador lo descarga en Windows 10 si falta).
- Las compilaciones aún no tienen firma de código, por lo que Windows SmartScreen puede mostrar una advertencia. Tras verificar la suma de comprobación, elige **Más información** y luego **Ejecutar de todas formas**.
- Los instaladores instalan la aplicación por equipo en Program Files.
- El análisis directo de NTFS MFT requiere permisos de administrador; las sesiones sin elevación y los volúmenes no NTFS utilizan el recorrido de directorios.

### Notas para macOS (beta)

- Requiere macOS 15 o posterior en Apple Silicon o Intel. Abre el DMG y arrastra `ByteForest.app` a **Aplicaciones**.
- Las compilaciones llevan firma ad hoc y no están notarizadas por Apple, así que Gatekeeper puede pedirte aprobar el primer inicio en **Privacidad y seguridad** ([instrucciones de Apple](https://support.apple.com/en-us/102445)).
- ByteForest analiza tu carpeta personal, el volumen de datos del Mac, discos montados localmente o cualquier carpeta elegida en el diálogo del sistema recorriendo directorios con los permisos del usuario actual. Las entradas omitidas aparecen en la barra de estado, y los clones APFS, bloques compartidos e instantáneas pueden hacer que los totales difieran del uso del volumen.

## Inicio rápido

1. Instala ByteForest desde [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) y abre la aplicación.
2. Comienza en **Overview** para revisar CPU, memoria y discos en vivo; luego haz clic en **Scan** junto a una unidad, elige una ubicación en la barra lateral (**Choose folder…** para cualquier otra carpeta) o suelta una carpeta sobre la ventana.
3. En unidades NTFS de Windows, pulsa **Fast scan (admin)** si deseas reiniciar con permisos elevados para el análisis directo de MFT.
4. Explora los resultados en **Treemap** o **Sunburst** (rueda del ratón hacia arriba o doble clic para acercar; rueda hacia abajo o migas de pan para alejar), revisa **Largest files** o **Duplicates** y mira las sugerencias de **Cleanup**. Allí también compruebas todo lo seleccionado antes de moverlo a la Papelera.

## CLI

Ejecuta `byteforest` desde un terminal con permisos de administrador en Windows para habilitar el escáner NTFS MFT.

```text
byteforest drives                                                     # listar unidades montadas (admite --json)
byteforest scan C: --top 20                                           # analizar y mostrar los 20 elementos mayores
byteforest scan C: --top 20 --json                                    # misma salida en JSON
byteforest scan C: --save-snapshot before.bfsnap                      # guardar una instantánea .bfsnap
byteforest scan C: --diff before.bfsnap                               # comparar análisis con una instantánea (admite --json)
byteforest scan C: --exclude node_modules --exclude "C:\Windows\WinSxS"
byteforest scan D:\Projects --export report.csv --export-depth 3 --export-rows 10000
byteforest dupes D:\Photos --min-size 10M --top 20                    # duplicados exactos BLAKE3 (--include-hidden, --exclude, --json)
byteforest suggest C: --top 5                                         # listar cachés, compilaciones e instaladores antiguos que se pueden quitar; solo lee (--min-size, --exclude, --json)
byteforest bench C: --runs 3                                          # ejecutar varios análisis e informar tiempo y memoria
```

`--export` escribe JSON cuando la ruta de salida termina en `.json` y CSV en caso contrario (`--export-depth` acepta `0..=16`, predeterminado `2`; `--export-rows` acepta `1..=1000000`, predeterminado `10000`).

## Compilar desde el código fuente

Requisitos previos:

- Toolchain estable de Rust (fijada en `rust-toolchain.toml`)
- Node.js 24 o posterior
- Windows: Visual Studio Build Tools (toolchain MSVC x64 y Windows SDK)
- macOS: Xcode Command Line Tools (y los destinos de Rust `aarch64-apple-darwin` y `x86_64-apple-darwin` para compilaciones universales)

```powershell
git clone https://github.com/ErnarIT12/ByteForest.git
cd ByteForest
npm --prefix app ci
npm --prefix app run build         # compilar el frontend antes de comandos Cargo en todo el workspace
cargo test --workspace             # ejecutar pruebas de Rust
npm --prefix app test              # ejecutar pruebas del frontend
npm --prefix app run tauri build   # compilar instaladores de escritorio
```

Para ejecutar la aplicación de escritorio en modo desarrollo:

```powershell
npm --prefix app run tauri dev
```

Para compilar un DMG universal en macOS:

```bash
npm --prefix app run tauri build -- --target universal-apple-darwin --bundles dmg
```

Consulta [CONTRIBUTING.md](CONTRIBUTING.md) para las comprobaciones de estilo (`cargo fmt`, `cargo clippy`, `cargo deny check`, `typecheck`, `lint`) y las pruebas de integración MFT con permisos elevados en Windows (`BF_ADMIN_TESTS=1`).

## Estructura del proyecto

```text
ByteForest/
├── crates/
│   ├── bf-ntfs/        # Analizador puro de volúmenes NTFS y registros MFT (sin APIs de Windows)
│   ├── bf-core/        # Árbol de archivos, agregados, diseño treemap/sunburst, instantáneas, sugerencias de limpieza, informes (sin APIs de Windows)
│   ├── bf-scan/        # Escáner NTFS MFT (bloques + registro a registro), recorrido paralelo, verificación BLAKE3
│   └── bf-cli/         # Binario de línea de comandos `byteforest` (drives, scan, dupes, suggest, bench)
└── app/
    ├── src/            # Interfaz React 19 + TypeScript, stores Zustand, pruebas Vitest
    └── src-tauri/      # Shell de escritorio Tauri 2, comandos IPC, muestreador sysinfo de Overview, integración con Papelera
```

El árbol analizado permanece en memoria dentro de Rust; la interfaz solicita fragmentos acotados (hasta 1 000 hijos de carpeta o 20 000 elementos de treemap/sunburst por vista).

## Contribuir

Se agradecen los issues y los pull requests. Lee [CONTRIBUTING.md](CONTRIBUTING.md) y el [Código de conducta](CODE_OF_CONDUCT.md) antes de abrir un pull request.

## Seguridad

Informa de las vulnerabilidades de forma privada mediante GitHub Security Advisories como se indica en [SECURITY.md](SECURITY.md). No abras issues públicos para problemas de seguridad.

## Licencia

Con doble licencia a tu elección bajo cualquiera de las siguientes:

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE))
- MIT License ([LICENSE-MIT](LICENSE-MIT))

Salvo que indiques expresamente lo contrario, cualquier contribución enviada intencionadamente para su inclusión en este repositorio se licenciará de forma doble como arriba, sin términos ni condiciones adicionales.

## Agradecimientos

Construido con [Tauri](https://v2.tauri.app), [React](https://react.dev), [Zustand](https://zustand-demo.pmnd.rs), [TanStack Virtual](https://tanstack.com/virtual), [sysinfo](https://github.com/GuillaumeGomez/sysinfo), [BLAKE3](https://github.com/BLAKE3-team/BLAKE3), [Rayon](https://github.com/rayon-rs/rayon), [clap](https://github.com/clap-rs/clap) y [trash](https://github.com/Byron/trash-rs). Los iconos proceden de [Lucide](https://lucide.dev) (ISC). Inspirado en WinDirStat y WizTree; la interfaz minimalista toma inspiración de UX de [Radix](https://github.com/colinvkim/Radix) (MIT), sin usar código de Radix.

La interfaz incluye las fuentes [Geist y Geist Mono](https://github.com/vercel/geist-font) de los Geist Project Authors bajo la licencia [SIL Open Font License 1.1](app/public/Geist-OFL.txt).
