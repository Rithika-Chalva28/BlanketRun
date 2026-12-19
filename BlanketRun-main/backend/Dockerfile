FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends curl unzip ca-certificates \
 && curl -sSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o /tmp/awscli.zip \
 && unzip -q /tmp/awscli.zip -d /tmp && /tmp/aws/install \
 && rm -rf /tmp/aws /tmp/awscli.zip && apt-get clean && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir aws-sam-cli

WORKDIR /app
CMD ["bash"]