#!/usr/bin/env bash
# plane-custom: un solo script para publicar desde tu PC y desplegar en el VPS.
#
# GHCR "usuario": es tu GitHub username (o org). Docker exige el *namespace* en
#   minúsculas; el script convierte GHCR_OWNER a minúsculas (TakenCC → takencc).
#   Las imágenes quedan: ghcr.io/takencc/plane-custom-web:TAG
#
# TAG: cualquier etiqueta de imagen (ej. v1.0.0, 20250512, main). Si no defines
#   PLANE_CUSTOM_TAG en .env.deploy, en modo "local" se genera fecha-gitsha y se
#   guarda en .last-image-tag; en modo "vps" se usa esa misma si no pones TAG.
#
# Uso:
#   ./deployments/plane-custom/deploy.sh init          # crea .env.deploy desde el ejemplo
#   ./deployments/plane-custom/deploy.sh local         # build + push (tu máquina)
#   ./deployments/plane-custom/deploy.sh vps          # comprobaciones .env + pull + migrator + up (VPS)
#
# Requisitos: Docker con plugin "docker compose", estás en la raíz del repo o
#   el script localiza la raíz solo. Para push: docker login ghcr.io (o GHCR_TOKEN).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE=(docker compose -f "${REPO_ROOT}/docker-compose.yml" -f "${SCRIPT_DIR}/docker-compose.publish.yml")
DEPLOY_ENV="${SCRIPT_DIR}/.env.deploy"
LAST_TAG_FILE="${SCRIPT_DIR}/.last-image-tag"
EXAMPLE_ENV="${SCRIPT_DIR}/.env.deploy.example"

die() {
  echo "error: $*" >&2
  exit 1
}

load_root_env() {
  # Carga .env de la raíz del repo (POSTGRES_*, LISTEN_* , etc.) sin sobreescribir
  # variables ya exportadas en el shell.
  if [[ -f "${REPO_ROOT}/.env" ]]; then
    set -a
    # shellcheck disable=SC1090
    source "${REPO_ROOT}/.env"
    set +a
  fi
}

load_deploy_env() {
  [[ -f "${DEPLOY_ENV}" ]] || die "no existe ${DEPLOY_ENV}. Ejecuta: $0 init"
  set -a
  # shellcheck disable=SC1090
  source "${DEPLOY_ENV}"
  set +a
  [[ -n "${GHCR_OWNER:-}" ]] || die "GHCR_OWNER vacío en ${DEPLOY_ENV} (tu usuario u org de GitHub)"
  # Docker / OCI: el nombre de repositorio (namespace en la ruta) debe ir en minúsculas.
  GHCR_OWNER="$(printf '%s' "${GHCR_OWNER}" | tr '[:upper:]' '[:lower:]')"
  export GHCR_OWNER
  export REGISTRY="ghcr.io/${GHCR_OWNER}"
}

resolve_tag_local() {
  if [[ -n "${PLANE_CUSTOM_TAG:-}" ]]; then
    export TAG="${PLANE_CUSTOM_TAG}"
    return
  fi
  local sha
  sha="$(git -C "${REPO_ROOT}" rev-parse --short HEAD 2>/dev/null || echo no-git)"
  export TAG="$(date +%Y%m%d)-${sha}"
}

resolve_tag_vps() {
  if [[ -n "${PLANE_CUSTOM_TAG:-}" ]]; then
    export TAG="${PLANE_CUSTOM_TAG}"
    return
  fi
  if [[ -f "${LAST_TAG_FILE}" ]]; then
    export TAG="$(tr -d '[:space:]' <"${LAST_TAG_FILE}")"
    [[ -n "${TAG}" ]] || die "archivo ${LAST_TAG_FILE} vacío"
    return
  fi
  die "define PLANE_CUSTOM_TAG en ${DEPLOY_ENV} o copia ${LAST_TAG_FILE} desde tu PC (salida del último \"local\")"
}

ghcr_login_noninteractive() {
  if [[ -n "${GHCR_TOKEN:-}" ]]; then
    echo "${GHCR_TOKEN}" | docker login ghcr.io -u "${GHCR_OWNER}" --password-stdin
  fi
}

# Comprobaciones antes de pull/migrate/up en VPS (evita fallos típicos: .env faltante,
# SECRET_KEY, proxy sin env_file en compose antiguo, etc.).
check_vps_prerequisites() {
  local root_env="${REPO_ROOT}/.env"
  local api_env="${REPO_ROOT}/apps/api/.env"

  [[ -f "${root_env}" ]] ||
    die "falta ${root_env}. Copia desde .env.example en la raíz del repo (POSTGRES_*, RABBITMQ_*, LISTEN_HTTP_PORT, …)."

  [[ -f "${api_env}" ]] ||
    die "falta ${api_env}. Copia desde apps/api/.env.example y edita SECRET_KEY, WEB_URL, CORS, DATABASE_URL (misma contraseña Postgres que .env raíz)."

  grep -qE '^[[:space:]]*SECRET_KEY[[:space:]]*=' "${api_env}" ||
    die "apps/api/.env: añade SECRET_KEY=… (obligatorio en contenedor API). Genera: openssl rand -base64 48"

  if grep -m1 -E '^[[:space:]]*SECRET_KEY[[:space:]]*=' "${api_env}" | grep -qE '=[[:space:]]*(""|'"'"''"'"')?[[:space:]]*$'; then
    die "apps/api/.env: SECRET_KEY vacío. Genera: openssl rand -base64 48"
  fi

  command -v docker >/dev/null 2>&1 || die "docker no está en PATH"
  docker compose version >/dev/null 2>&1 || die "instala plugin «docker compose»"
}

print_vps_post_deploy_hints() {
  local http_port="${LISTEN_HTTP_PORT:-80}"
  local https_port="${LISTEN_HTTPS_PORT:-443}"
  echo
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "VPS — recordatorios (fallos que ya vimos en despliegues reales)"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "  • GHCR: si pull dice «unauthorized», docker login ghcr.io (PAT read:packages) o GHCR_TOKEN en .env.deploy."
  echo "  • Proxy Plane escucha en el host: puerto ${http_port} (HTTP) y ${https_port} (HTTPS→contenedor 443)."
  if [[ "${http_port}" == "80" ]]; then
    echo "  • LISTEN_HTTP_PORT=80: si ya tienes Caddy/nginx en el 80 del host, pon LISTEN_HTTP_PORT=7000 (u otro) en .env raíz y recrea el servicio proxy."
  fi
  echo "  • Caddy/nginx en OTRO stack Docker: no uses hostname del compose de Plane (plane-*-proxy-1) salvo que compartan red. Usa IP del host hacia :${http_port} (ej. reverse_proxy http://172.22.0.1:${http_port}) o une redes Docker."
  echo "  • apps/api/.env: WEB_URL, CORS_ALLOWED_ORIGINS, APP_BASE_URL, ADMIN_BASE_URL, SPACE_BASE_URL, LIVE_BASE_URL = misma URL pública (https://dominio), sin puertos :3000/:3001 internos."
  echo "  • Postgres: mismas credenciales en .env raíz y apps/api/.env; DATABASE_URL coherente. Volumen pgdata ya inicializado → cambiar solo .env no cambia contraseña en disco (down + volume rm o alinear contraseña)."
  echo "  • USE_MINIO / AWS_S3_ENDPOINT_URL: en Docker, endpoint Minio suele ser http://plane-minio:9000 (no localhost:9000)."
  echo "  • Migraciones Django «changes not yet reflected»: arrastra este repo, reconstruye la imagen api (incluye plane/db/migrations) y vuelve a ./deployments/plane-custom/deploy.sh vps. Si persiste, en el contenedor api: python manage.py showmigrations db | tail."
  echo "  • Time tracking (horas): en Postgres, «issues» debe tener columnas estimated_duration y spent_duration (migración 0122). Si PATCH devuelve 200/204 pero al recargar no ves datos, la imagen web/api suele estar desactualizada respecto al código del branch."
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
}

cmd_init() {
  if [[ -f "${DEPLOY_ENV}" ]]; then
    echo "ya existe ${DEPLOY_ENV} — no se sobrescribe."
    exit 0
  fi
  cp "${EXAMPLE_ENV}" "${DEPLOY_ENV}"
  echo "creado ${DEPLOY_ENV}. Edita GHCR_OWNER (tu usuario de GitHub) y guarda."
}

cmd_local() {
  load_root_env
  load_deploy_env
  resolve_tag_local
  export REGISTRY
  export TAG
  echo "REGISTRY=${REGISTRY}"
  echo "TAG=${TAG}"
  echo "${TAG}" >"${LAST_TAG_FILE}"
  echo "etiqueta guardada en ${LAST_TAG_FILE} (cópiala al VPS junto al repo o solo este archivo)"

  ghcr_login_noninteractive

  echo "GHCR: hace falta 'docker login ghcr.io' con un token que pueda **subir paquetes** (scope write:packages en PAT classic). Si el push devuelve «denied», mira el mensaje al final del script o deployments/plane-custom/README.md."
  echo

  if ! (
    cd "${REPO_ROOT}"
    export REGISTRY TAG
    "${COMPOSE[@]}" build
    if "${COMPOSE[@]}" push; then
      exit 0
    fi
    echo "aviso: compose push falló; intentando docker push por imagen…" >&2
    ec=0
    for image in \
      "${REGISTRY}/plane-custom-web:${TAG}" \
      "${REGISTRY}/plane-custom-admin:${TAG}" \
      "${REGISTRY}/plane-custom-space:${TAG}" \
      "${REGISTRY}/plane-custom-live:${TAG}" \
      "${REGISTRY}/plane-custom-api:${TAG}" \
      "${REGISTRY}/plane-custom-proxy:${TAG}"; do
      docker push "${image}" || ec=1
    done
    exit "${ec}"
  ); then
    echo >&2
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" >&2
    echo "Push a GHCR rechazado (denied) o fallido. Comprueba:" >&2
    echo "  1) PAT: https://github.com/settings/tokens → «Generate new token (classic)»" >&2
    echo "     Scopes: marca **write:packages** y **read:packages** (y **read:org** si empujas desde una org)." >&2
    echo "  2) Login (el usuario es tu cuenta GitHub; la contraseña es el PAT, no la de GitHub):" >&2
    echo "       echo TU_PAT | docker login ghcr.io -u ${GHCR_OWNER} --password-stdin" >&2
    echo "  3) SSO: si tu empresa usa GitHub SSO, en la lista de tokens → «Configure SSO» → Authorize." >&2
    echo "  4) Fine-grained token: debe incluir permiso **Packages** en escritura." >&2
    echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" >&2
    exit 1
  fi

  echo
  echo "listo. en el VPS usa el mismo repo y .env.deploy (mismo GHCR_OWNER) y:"
  echo "  PLANE_CUSTOM_TAG=${TAG}   # o copia .last-image-tag"
  echo "  ${SCRIPT_DIR}/deploy.sh vps"
}

cmd_vps() {
  load_root_env
  load_deploy_env
  check_vps_prerequisites
  resolve_tag_vps
  export REGISTRY
  export TAG
  echo "REGISTRY=${REGISTRY}"
  echo "TAG=${TAG}"

  ghcr_login_noninteractive

  (
    cd "${REPO_ROOT}"
    "${COMPOSE[@]}" pull
    "${COMPOSE[@]}" run --rm migrator
    "${COMPOSE[@]}" up -d --no-build
  )

  echo "plane-custom arriba (proxy según LISTEN_* en .env raíz)."
  print_vps_post_deploy_hints
}

usage() {
  cat <<EOF
Uso: $0 init | local | vps

  GHCR usuario  = GHCR_OWNER en .env.deploy (= usuario u org de GitHub, sin @)
  TAG           = PLANE_CUSTOM_TAG opcional; si no, "local" genera y guarda .last-image-tag

Comandos:
  init   Crea .env.deploy desde .env.deploy.example
  local  Build + push imágenes (ejecutar en tu PC; requiere docker login ghcr.io)
  vps    Pull + migrator + up --no-build (ejecutar en el VPS)
EOF
}

main() {
  case "${1:-}" in
    init) cmd_init ;;
    local) cmd_local ;;
    vps) cmd_vps ;;
    *) usage; exit 1 ;;
  esac
}

main "$@"
