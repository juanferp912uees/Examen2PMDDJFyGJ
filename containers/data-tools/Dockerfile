FROM python:3.12-slim

WORKDIR /workspace
COPY containers/data-tools/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

ENTRYPOINT ["python"]
