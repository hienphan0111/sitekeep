FROM scratch AS age-amd64
ADD --checksum=sha256:63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz /age.tar.gz
FROM scratch AS age-arm64
ADD --checksum=sha256:2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192f899eab436 https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-arm64.tar.gz /age.tar.gz
FROM age-${TARGETARCH} AS age
FROM rclone/rclone:1.76.1@sha256:62dae32d3bf7a5d665b6bdb184ae8a154f94a4ef3481de0172d9f25768166134 AS rclone
FROM postgres:17-alpine
RUN --mount=type=bind,from=age,source=/age.tar.gz,target=/tmp/age.tar.gz \
    tar -xzOf /tmp/age.tar.gz age/age > /usr/local/bin/age && chmod 755 /usr/local/bin/age && age --version
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
