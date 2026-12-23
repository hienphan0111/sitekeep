FROM rclone/rclone:1.76.1@sha256:62dae32d3bf7a5d665b6bdb184ae8a154f94a4ef3481de0172d9f25768166134 AS rclone
FROM postgres:17-alpine
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
