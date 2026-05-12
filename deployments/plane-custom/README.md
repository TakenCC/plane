# plane-custom — despliegue con imágenes en GHCR

Todo está en **`deploy.sh`** (build/push en tu PC y pull/up en el VPS).

## Respuestas cortas

- **¿Usuario GHCR?** = tu usuario u org de GitHub. Docker exige **minúsculas** en el namespace de la imagen; `deploy.sh` convierte `GHCR_OWNER` solo (p. ej. `TakenCC` → `ghcr.io/takencc/plane-custom-web:…`).
- **¿Qué va en TAG?** Cualquier etiqueta (`v1`, `20250512`, …). Si no pones `PLANE_CUSTOM_TAG` en `.env.deploy`, en tu PC el script genera `YYYYMMDD-gitsha` y lo guarda en `.last-image-tag` para que el VPS lo use al hacer `vps` (si copias ese archivo) o puedes fijar `PLANE_CUSTOM_TAG` igual en ambos sitios.

## Uso

```bash
# 1) Una vez: crear configuración
./deployments/plane-custom/deploy.sh init
# Edita deployments/plane-custom/.env.deploy → GHCR_OWNER=tu-usuario-github

# 2) Una vez en tu PC: login a GitHub Container Registry
docker login ghcr.io -u TU_USUARIO_GITHUB

# 3) Tu PC: compilar y publicar
./deployments/plane-custom/deploy.sh local

# 4) VPS: mismo repo, mismos .env (raíz + apps/api/.env), mismo .env.deploy,
#    y copia .last-image-tag desde el PC (o define PLANE_CUSTOM_TAG igual que el build).
docker login ghcr.io   # si las imágenes son privadas
./deployments/plane-custom/deploy.sh vps
```

Opcional en `.env.deploy`: `GHCR_TOKEN=…` para `docker login` no interactivo en el VPS.

## Si el push dice `denied`

El build ya salió bien; el fallo es **permiso del registry**, no del código.

1. Crea un **Personal Access Token (classic)**: [Tokens](https://github.com/settings/tokens) → _Generate new token (classic)_.
2. Marca al menos **`write:packages`** y **`read:packages`** (si publicas bajo una org con SSO, a veces hace falta **`read:org`**).
3. Inicia sesión en Docker con **usuario = tu cuenta de GitHub** y **contraseña = el PAT** (no uses la contraseña de la cuenta):

   ```bash
   echo "ghp_xxxxxxxx" | docker login ghcr.io -u takencc --password-stdin
   ```

   (Puedes usar `TakenCC` o `takencc` como usuario; lo habitual es el mismo nombre que en GitHub.)

4. Si tu empresa usa **GitHub SSO**: en la lista de tokens, en el menú del PAT → **Configure SSO** → _Authorize_ para tu org.
5. Con **fine-grained token**, el permiso **Packages** debe permitir **escritura** en el ámbito correcto (usuario u org).

Luego vuelve a ejecutar `./deployments/plane-custom/deploy.sh local` (o solo `docker compose … push` si las imágenes ya están construidas).

Ver comentarios al inicio de **`deploy.sh`** para más detalle.
