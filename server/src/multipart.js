/**
 * Zero-dependency streaming multipart/form-data parser for image uploads.
 * Enforces strict byte and file count limits while reading the stream to prevent DoS.
 */
export function parseMultipart(req, { maxTotalBytes = 28 * 1024 * 1024, maxFiles = 10 } = {}) {
  return new Promise((resolve, reject) => {
    const contentType = req.headers['content-type'] || '';
    const match = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!match) {
      return reject(
        Object.assign(new Error('Thiếu multipart boundary trong yêu cầu upload.'), { status: 400 })
      );
    }
    const boundary = (match[1] || match[2]).trim();
    const delimiter = Buffer.from(`--${boundary}`);

    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', chunk => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxTotalBytes) {
        aborted = true;
        req.resume();
        return reject(
          Object.assign(new Error('Tổng dung lượng ảnh tải lên vượt quá giới hạn cho phép.'), {
            status: 413
          })
        );
      }
      chunks.push(chunk);
    });

    req.on('error', err => {
      if (!aborted) {
        aborted = true;
        reject(err);
      }
    });

    req.on('end', () => {
      if (aborted) return;
      try {
        const body = Buffer.concat(chunks);
        const fields = {};
        const files = [];

        let start = body.indexOf(delimiter);
        while (start !== -1) {
          start += delimiter.length;
          // Closing boundary "--boundary--"
          if (body[start] === 0x2d && body[start + 1] === 0x2d) break;
          // Skip CRLF after boundary
          if (body[start] === 0x0d && body[start + 1] === 0x0a) start += 2;

          const nextBoundary = body.indexOf(delimiter, start);
          if (nextBoundary === -1) break;

          // Strip trailing CRLF before next boundary
          let partEnd = nextBoundary;
          if (body[partEnd - 2] === 0x0d && body[partEnd - 1] === 0x0a) {
            partEnd -= 2;
          }

          const part = body.subarray(start, partEnd);
          const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
          if (headerEnd !== -1) {
            const rawHeaders = part.subarray(0, headerEnd).toString('utf8');
            const content = part.subarray(headerEnd + 4);

            const dispMatch = rawHeaders.match(/content-disposition:\s*form-data;\s*([^\r\n]+)/i);
            if (dispMatch) {
              const nameMatch = dispMatch[1].match(/name="([^"]+)"/i);
              const fileMatch = dispMatch[1].match(/filename="([^"]*)"/i);
              const fieldName = nameMatch ? nameMatch[1] : '';

              if (fileMatch) {
                if (files.length >= maxFiles) {
                  return reject(
                    Object.assign(new Error(`Chỉ được tải lên tối đa ${maxFiles} ảnh mỗi lần.`), {
                      status: 400
                    })
                  );
                }
                const typeMatch = rawHeaders.match(/content-type:\s*([^\r\n;]+)/i);
                files.push({
                  fieldName,
                  originalName: fileMatch[1].slice(0, 180),
                  mimeType: typeMatch ? typeMatch[1].trim().toLowerCase() : '',
                  buffer: Buffer.from(content),
                  size: content.length
                });
              } else if (fieldName) {
                fields[fieldName] = content.toString('utf8');
              }
            }
          }

          start = nextBoundary;
        }

        resolve({ fields, files });
      } catch {
        reject(Object.assign(new Error('Không thể đọc dữ liệu tệp tải lên.'), { status: 400 }));
      }
    });
  });
}
