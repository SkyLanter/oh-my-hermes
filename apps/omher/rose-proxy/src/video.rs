//! Serve the content-addressed phone wallpaper directly from disk. A mobile
//! browser can probe the first bytes, seek to the end, then loop from cache.
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::net::TcpStream;
use std::path::Path;
use std::time::Duration;

fn versioned_loop(url: &str) -> bool {
    url.strip_prefix("/assets/night-loop-")
        .and_then(|s| s.strip_suffix(".mp4"))
        .is_some_and(|hash| {
            hash.len() == 8
                && hash
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        })
}

// Return inclusive offsets. Do not accept a plus sign, multipart requests,
// overflow or an empty suffix as a valid byte position.
fn byte_range(header: &str, size: u64) -> Option<(u64, u64)> {
    let last = size.checked_sub(1)?;
    let (unit, value) = header.split_once('=')?;
    if !unit.eq_ignore_ascii_case("bytes") {
        return None;
    }
    let number = |s: &str| -> Option<u64> {
        if !s.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        s.parse().ok()
    };
    let (left, right) = value.trim().split_once('-')?;
    if left.is_empty() {
        let count = number(right)?;
        return (count > 0).then_some((size.saturating_sub(count), last));
    }
    let start = number(left)?;
    let end = if right.is_empty() {
        last
    } else {
        number(right)?.min(last)
    };
    (start <= end).then_some((start, end))
}

pub(super) fn serve(
    socket: &mut TcpStream,
    dist: &Path,
    url: &str,
    head: bool,
    range: Option<&str>,
) -> io::Result<()> {
    if !versioned_loop(url) {
        return super::respond(socket, 404, "text/plain", b"");
    }
    let path = dist.join(&url[1..]);
    if !fs::symlink_metadata(&path).is_ok_and(|m| m.is_file()) {
        return super::respond(socket, 404, "text/plain", b"");
    }
    let mut file = File::open(path)?;
    let size = file.metadata()?.len();
    let mut magic = [0; 8];
    if file.read_exact(&mut magic).is_err() || &magic[4..] != b"ftyp" {
        return super::respond(socket, 404, "text/plain", b"");
    }
    socket.set_write_timeout(Some(Duration::from_secs(30)))?;
    send(socket, file, size, head, range)
}

fn send(
    mut out: impl Write,
    mut file: impl Read + Seek,
    size: u64,
    head: bool,
    range: Option<&str>,
) -> io::Result<()> {
    // HTTP ranges apply to GET. HEAD describes the complete representation.
    let (status, offset, len, field) = match range.filter(|_| !head) {
        None => ("200 OK", 0, size, String::new()),
        Some(header) => match byte_range(header, size) {
            Some((start, end)) => (
                "206 Partial Content", start, end - start + 1,
                format!("Content-Range: bytes {start}-{end}/{size}\r\n"),
            ),
            None => return write!(out,
                "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{size}\r\n\
                 Accept-Ranges: bytes\r\nContent-Length: 0\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"),
        },
    };
    write!(out, "HTTP/1.1 {status}\r\nContent-Type: video/mp4\r\nAccept-Ranges: bytes\r\n\
                 {field}Content-Length: {len}\r\nCache-Control: private, max-age=31536000, immutable\r\n\
                 X-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n")?;
    if !head {
        file.seek(SeekFrom::Start(offset))?;
        let mut remaining = len;
        let mut chunk = [0; 32 * 1024];
        while remaining > 0 {
            let n = remaining.min(chunk.len() as u64) as usize;
            file.read_exact(&mut chunk[..n])?;
            out.write_all(&chunk[..n])?;
            remaining -= n as u64;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn only_versioned_loop_names() {
        assert!(versioned_loop("/assets/night-loop-Az9_-abC.mp4"));
        for url in [
            "/assets/night-loop-short.mp4",
            "/assets/night-loop-123456789.mp4",
            "/assets/night-loop-1234/678.mp4",
            "/assets/night-loop-1234\\678.mp4",
            "/assets/night-loop-......12.mp4",
            "/assets/night-loop-12345678.mov",
            "/assets/other-12345678.mp4",
        ] {
            assert!(!versioned_loop(url), "{url}");
        }
    }

    #[test]
    fn bounded_open_and_suffix_ranges() {
        for (value, expected) in [
            ("bytes=0-1", (0, 1)),
            ("bytes=7-", (7, 9)),
            ("bytes=-2", (8, 9)),
            ("Bytes=9-99", (9, 9)),
            ("bytes=-11", (0, 9)),
            ("bytes=3-3", (3, 3)),
        ] {
            assert_eq!(byte_range(value, 10), Some(expected), "{value}");
        }
    }

    #[test]
    fn invalid_and_unsatisfiable_ranges() {
        for value in [
            "bytes=9-1",
            "bytes=10-",
            "items=0-1",
            "bytes=-0",
            "bytes=-",
            "bytes=+1-4",
            "bytes=0-1,4-5",
            "bytes=18446744073709551616-",
            "bytes=2--3",
        ] {
            assert_eq!(byte_range(value, 10), None, "{value}");
        }
        assert_eq!(byte_range("bytes=-1", 0), None);
    }

    fn response(head: bool, range: Option<&str>) -> String {
        let mut result = Vec::new();
        send(&mut result, Cursor::new(b"0123456789"), 10, head, range).unwrap();
        String::from_utf8(result).unwrap()
    }

    #[test]
    fn head_get_and_safari_probe() {
        let full = response(false, None);
        assert!(full.starts_with("HTTP/1.1 200 OK"));
        assert!(full.contains("Content-Type: video/mp4\r\nAccept-Ranges: bytes"));
        assert!(full
            .contains("Content-Length: 10\r\nCache-Control: private, max-age=31536000, immutable"));
        assert!(full.ends_with("\r\n\r\n0123456789"));
        assert_eq!(
            response(true, Some("bytes=0-1")),
            full.trim_end_matches("0123456789")
        );
        let probe = response(false, Some("bytes=0-1"));
        assert!(probe.starts_with("HTTP/1.1 206 Partial Content"));
        assert!(probe.contains("Content-Range: bytes 0-1/10\r\nContent-Length: 2"));
        assert!(probe.ends_with("\r\n\r\n01"));
        let err = response(false, Some("bytes=15-"));
        assert!(err.starts_with("HTTP/1.1 416 Range Not Satisfiable"));
        assert!(err.contains("Content-Range: bytes */10"));
        assert!(err.ends_with("\r\n\r\n"));
    }

    #[test]
    fn stream_crosses_chunk_boundary_without_overread() {
        let data = vec![b'x'; 100000];
        let mut result = Vec::new();
        send(
            &mut result,
            Cursor::new(data),
            100000,
            false,
            Some("bytes=8000-88000"),
        )
        .unwrap();
        let start = super::super::find(&result, b"\r\n\r\n").unwrap() + 4;
        assert_eq!(&result[start..], vec![b'x'; 80001]);
    }
}
