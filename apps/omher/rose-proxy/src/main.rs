// Test-only front for the omher phone redesign. Serves the test phone build, forwards everything else
// (page, relay, bridge) to the live phone server on 127.0.0.1:8797, and adds read-only fleet and profile routes.
// The live server and its files are never modified.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

mod video;

struct Cfg {
    listen: String,
    upstream: String,
    dist: PathBuf,
    live_origin: String,
    reader_token: String,
    hermes_home: PathBuf,
    backup_dir: PathBuf,
    hermes_exe: String,
}

fn main() {
    let arg = |k: &str, d: &str| env::var(k).unwrap_or_else(|_| d.to_string());
    let local = env::var("LOCALAPPDATA").unwrap_or_default();
    let cfg = Arc::new(Cfg {
        listen: arg("ROSE_LISTEN", "127.0.0.1:8799"),
        upstream: arg("ROSE_UPSTREAM", "127.0.0.1:8797"),
        dist: PathBuf::from(arg("ROSE_DIST", ".")),
        live_origin: arg("ROSE_LIVE_ORIGIN", "http://100.87.220.115:8798"),
        reader_token: fs::read_to_string(Path::new(&local).join("OMH-Fleet-Reader").join("token.txt")).map(|s| s.trim().to_string()).unwrap_or_default(),
        hermes_home: PathBuf::from(arg("ROSE_HERMES_HOME", &Path::new(&local).join("OMH-Stock-702").join("hermes-home").to_string_lossy())),
        backup_dir: PathBuf::from(arg("ROSE_BACKUP", &Path::new(&local).join("OMH-Stock-702").join("backups").join("omher-rose-profiles").to_string_lossy())),
        hermes_exe: arg("ROSE_HERMES", r"C:\hermes\payload\bin\hermes.exe"),
    });
    let listener = TcpListener::bind(&cfg.listen).expect("bind");
    eprintln!("rose proxy listening on {} -> {}", cfg.listen, cfg.upstream);
    for s in listener.incoming().flatten() {
        let cfg = cfg.clone();
        thread::spawn(move || {
            let _ = handle(s, cfg);
        });
    }
}

fn read_head(s: &mut TcpStream) -> std::io::Result<(Vec<u8>, Vec<u8>)> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 8192];
    loop {
        let n = s.read(&mut tmp)?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(i) = find(&buf, b"\r\n\r\n") {
            let rest = buf.split_off(i + 4);
            return Ok((buf, rest));
        }
        if buf.len() > 1 << 20 {
            break;
        }
    }
    Ok((buf, Vec::new()))
}

fn find(h: &[u8], n: &[u8]) -> Option<usize> {
    h.windows(n.len()).position(|w| w == n)
}

fn headers(head: &[u8]) -> (String, String, HashMap<String, String>) {
    let text = String::from_utf8_lossy(head);
    let mut lines = text.split("\r\n");
    let first = lines.next().unwrap_or("");
    let mut p = first.split(' ');
    let method = p.next().unwrap_or("").to_string();
    let path = p.next().unwrap_or("/").to_string();
    let mut h = HashMap::new();
    for l in lines {
        if let Some((k, v)) = l.split_once(':') {
            h.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    (method, path, h)
}

fn respond(s: &mut TcpStream, status: u16, ctype: &str, body: &[u8]) -> std::io::Result<()> {
    respond_with_cache(s, status, ctype, body, "no-store")
}

fn respond_with_cache(
    s: &mut TcpStream,
    status: u16,
    ctype: &str,
    body: &[u8],
    cache: &'static str,
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "Error",
    };
    let head = format!("HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: {cache}\r\nConnection: close\r\n\r\n", status, reason, ctype, body.len());
    s.write_all(head.as_bytes())?;
    s.write_all(body)?;
    Ok(())
}

fn mime(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "json" => "application/json",
        "html" => "text/html; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn handle(mut c: TcpStream, cfg: Arc<Cfg>) -> std::io::Result<()> {
    c.set_read_timeout(Some(Duration::from_secs(60)))?;
    let (head, rest) = read_head(&mut c)?;
    if head.is_empty() {
        return Ok(());
    }
    let (method, path, h) = headers(&head);
    let upgrade = h.get("upgrade").map(|v| v.eq_ignore_ascii_case("websocket")).unwrap_or(false);
    let pure = path.split('?').next().unwrap_or("").to_string();

    if !upgrade && pure.starts_with("/rose/") {
        return rose_route(&mut c, &method, &path, &h, rest, &cfg);
    }
    if !upgrade && matches!(method.as_str(), "GET" | "HEAD")
        && pure.starts_with("/assets/night-loop-") && pure.ends_with(".mp4")
    {
        // An If-Range validator we cannot match calls for the complete file.
        let range = h.get("range").filter(|_| !h.contains_key("if-range"));
        return video::serve(&mut c, &cfg.dist, &pure, method == "HEAD", range.map(String::as_str));
    }
    if !upgrade && method == "GET" && pure.starts_with("/assets/") {
        let rel = pure.trim_start_matches('/');
        if !rel.contains("..") {
            let f = cfg.dist.join(rel);
            if f.is_file() {
                let body = fs::read(&f)?;
                // Only the Vite image is immutable. Phone JS/CSS aliases can be replaced in place.
                if cacheable_sky(&path, &body)
                    && fs::symlink_metadata(&f).is_ok_and(|m| m.is_file())
                {
                    return respond_with_cache(
                        &mut c, 200, mime(&f), &body, "private, max-age=31536000, immutable",
                    );
                }
                return respond(&mut c, 200, mime(&f), &body);
            }
        }
    }

    // forward to the live phone server
    let host = h.get("host").cloned().unwrap_or_default();
    let origin = h.get("origin").cloned();
    // Ordinary responses are read to EOF. Ask for it on this one-use socket
    // instead of waiting for the upstream's HTTP/1.1 keep-alive timeout.
    let close_upstream = !h.contains_key("upgrade");
    let text = String::from_utf8_lossy(&head).to_string();
    let mut out = String::new();
    for (i, line) in text.trim_end_matches("\r\n\r\n").split("\r\n").enumerate() {
        if i > 0 {
            let k = line.split(':').next().unwrap_or("").trim().to_ascii_lowercase();
            if k == "origin" {
                out.push_str(&format!("Origin: {}\r\n", cfg.live_origin));
                continue;
            }
            if k == "accept-encoding" && !upgrade {
                continue;
            }
            if k == "connection" && close_upstream {
                continue;
            }
        }
        out.push_str(line);
        out.push_str("\r\n");
    }
    if close_upstream {
        out.push_str("Connection: close\r\n");
    }
    out.push_str("\r\n");
    let mut up = TcpStream::connect(&cfg.upstream)?;
    up.write_all(out.as_bytes())?;
    up.write_all(&rest)?;

    if upgrade {
        let mut c2 = c.try_clone()?;
        let mut up2 = up.try_clone()?;
        let t = thread::spawn(move || {
            let _ = std::io::copy(&mut c2, &mut up2);
            let _ = up2.shutdown(std::net::Shutdown::Write);
        });
        let _ = std::io::copy(&mut up, &mut c);
        let _ = c.shutdown(std::net::Shutdown::Write);
        let _ = t.join();
        return Ok(());
    }

    let mut resp = Vec::new();
    up.read_to_end(&mut resp)?;
    let is_html = find(&resp, b"\r\n\r\n").map(|i| String::from_utf8_lossy(&resp[..i]).to_ascii_lowercase().contains("text/html")).unwrap_or(false);
    if is_html && method == "GET" {
        if let Some(i) = find(&resp, b"\r\n\r\n") {
            let head_txt = String::from_utf8_lossy(&resp[..i]).to_string();
            let mut body = resp[i + 4..].to_vec();
            let chunked = head_txt.to_ascii_lowercase().contains("transfer-encoding: chunked");
            if chunked {
                body = dechunk(&body);
            }
            let mut html = String::from_utf8_lossy(&body).to_string();
            html = swap_assets(&html, &cfg.dist);
            let ws_from = cfg.live_origin.replacen("http", "ws", 1);
            let ws_to = format!("ws://{}", host);
            html = html.replace(&ws_from, &ws_to);
            let http_to = format!("http://{}", host);
            html = html.replace(&cfg.live_origin, &http_to);
            let mut new_head = String::new();
            for line in head_txt.split("\r\n") {
                let k = line.split(':').next().unwrap_or("").trim().to_ascii_lowercase();
                if k == "content-length" || k == "transfer-encoding" {
                    continue;
                }
                new_head.push_str(line);
                new_head.push_str("\r\n");
            }
            new_head.push_str(&format!("Content-Length: {}\r\n\r\n", html.len()));
            c.write_all(new_head.as_bytes())?;
            c.write_all(html.as_bytes())?;
            let _ = origin;
            return Ok(());
        }
    }
    c.write_all(&resp)?;
    Ok(())
}

#[cfg(test)]
mod forwarding_tests {
    use super::*;
    use std::net::Shutdown;

    // The fake upstream keeps the socket open unless explicitly asked to close.
    // A read timeout catches the old wait for EOF without a fixed sleep.
    fn exchange(fields: &str, response: &[u8]) -> String {
        let proxy = TcpListener::bind("127.0.0.1:0").unwrap();
        let upstream = TcpListener::bind("127.0.0.1:0").unwrap();
        let cfg = Arc::new(Cfg {
            listen: proxy.local_addr().unwrap().to_string(),
            upstream: upstream.local_addr().unwrap().to_string(),
            dist: PathBuf::from("unused-dist"),
            live_origin: "http://upstream".into(),
            reader_token: String::new(),
            hermes_home: PathBuf::new(),
            backup_dir: PathBuf::new(),
            hermes_exe: String::new(),
        });
        let mut client = TcpStream::connect(&cfg.listen).unwrap();
        let (socket, _) = proxy.accept().unwrap();
        let worker = thread::spawn(move || handle(socket, cfg));
        write!(client, "GET / HTTP/1.1\r\nHost: phone\r\n{fields}\r\n").unwrap();
        let (mut server, _) = upstream.accept().unwrap();
        let timeout = Some(Duration::from_secs(2));
        server.set_read_timeout(timeout).unwrap();
        client.set_read_timeout(timeout).unwrap();
        let request = String::from_utf8(read_head(&mut server).unwrap().0).unwrap();
        server.write_all(response).unwrap();
        if request
            .lines()
            .any(|line| line.eq_ignore_ascii_case("Connection: close"))
        {
            server.shutdown(Shutdown::Write).unwrap();
        }
        let mut received = vec![0; response.len()];
        let result = client.read_exact(&mut received);
        drop(server);
        drop(client);
        let forwarded = worker.join().unwrap();
        result.expect("the response must arrive before the upstream keep-alive expires");
        forwarded.unwrap();
        assert_eq!(received, response);
        request
    }

    const HTML: &[u8] = b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 2\r\n\r\nok";

    #[test]
    fn http11_without_connection_gets_close() {
        assert_eq!(
            exchange("", HTML),
            "GET / HTTP/1.1\r\nHost: phone\r\nConnection: close\r\n\r\n"
        );
    }

    #[test]
    fn replaces_all_connection_fields_and_returns_html_promptly() {
        let fields = "Connection: keep-alive\r\nX-Trace: 42\r\n\
                      cOnNeCtIoN: keep-alive, TE\r\nAccept-Encoding: gzip\r\n";
        assert_eq!(
            exchange(fields, HTML),
            "GET / HTTP/1.1\r\nHost: phone\r\nX-Trace: 42\r\nConnection: close\r\n\r\n"
        );
    }

    #[test]
    fn websocket_upgrade_keeps_the_tunnel_open() {
        let fields = "Connection: keep-alive, Upgrade\r\nUpgrade: WebSocket\r\n\
                      Origin: http://phone\r\n";
        let switching = b"HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\n\
                          Upgrade: websocket\r\n\r\n";
        assert_eq!(
            exchange(fields, switching),
            format!(
                "GET / HTTP/1.1\r\nHost: phone\r\n{}\r\n",
                fields.replace("http://phone", "http://upstream")
            )
        );
    }
}

fn dechunk(b: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let Some(j) = find(&b[i..], b"\r\n") else { break };
        let size = usize::from_str_radix(String::from_utf8_lossy(&b[i..i + j]).trim().split(';').next().unwrap_or("0"), 16).unwrap_or(0);
        i += j + 2;
        if size == 0 {
            break;
        }
        out.extend_from_slice(&b[i..(i + size).min(b.len())]);
        i += size + 2;
    }
    out
}

/// Replace the live page's phone script and stylesheet with the test build's.
// The entry file commits a complete release. Directory enumeration may
// return older hashed assets kept for existing clients in any order.
fn entry_pair(entry: &str) -> Option<(&str, &str)> {
    fn name<'a>(entry: &'a str, attr: &str, suffix: &str) -> Option<&'a str> {
        let mut found = entry.split(attr).skip(1);
        let value = found.next()?.split_once('"')?.0;
        let hash = value.strip_suffix(suffix)?;
        if found.next().is_some() || hash.is_empty() || hash.len() > 128 ||
            !hash.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_')) {
            return None;
        }
        Some(value)
    }
    Some((name(entry, "src=\"/assets/phone-", ".js")?,
          name(entry, "href=\"/assets/phone-", ".css")?))
}

fn versioned_sky(url: &str) -> bool {
    url.strip_prefix("/assets/night-sky-")
        .and_then(|s| s.strip_suffix(".png").or_else(|| s.strip_suffix(".jpg")))
        .is_some_and(|hash| {
            hash.len() == 8
                && hash.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        })
}

fn cacheable_sky(url: &str, body: &[u8]) -> bool {
    versioned_sky(url)
        && ((url.ends_with(".png") && body.starts_with(b"\x89PNG\r\n\x1a\n"))
            || (url.ends_with(".jpg") && body.starts_with(b"\xff\xd8\xff")))
}

// Vite can repeat the same URL in several rules. Skip the hint if the selected
// stylesheet names conflicting versions rather than guessing from disk order.
fn sky_url(css: &str) -> Option<&str> {
    let mut found = None;
    for rule in css.split("url(").skip(1) {
        let raw = rule.split_once(')')?.0.trim();
        let url = raw.strip_prefix('"').and_then(|s| s.strip_suffix('"'))
            .or_else(|| raw.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')))
            .unwrap_or(raw);
        if !url.contains("night-sky") {
            continue;
        }
        if !versioned_sky(url) || found.is_some_and(|old| old != url) {
            return None;
        }
        found = Some(url);
    }
    found
}

fn swap_assets(html: &str, dist: &Path) -> String {
    let Ok(entry) = fs::read_to_string(dist.join("phone.html")) else { return html.into() };
    let Some((js, css)) = entry_pair(&entry) else { return html.into() };
    let Ok(folder) = dist.join("assets").canonicalize() else { return html.into() };
    if ![js, css].into_iter().all(|part| {
        let p = folder.join(format!("phone-{part}"));
        fs::symlink_metadata(p).is_ok_and(|m| m.is_file() && m.len() > 0)
    }) { return html.into() }
    let out = replace_attr(html, "src=\"/assets/phone-", ".js\"", &format!("src=\"/assets/phone-{js}\""));
    let out = replace_attr(&out, "href=\"/assets/phone-", ".css\"", &format!("href=\"/assets/phone-{css}\""));
    if entry_pair(&out) != Some((js, css)) {
        return html.into();
    }
    let Some(head) = out.find("<head>") else { return out };
    if out.contains("/assets/night-sky-") {
        return out;
    }
    let Ok(style) = fs::read_to_string(folder.join(format!("phone-{css}"))) else { return out };
    let Some(url) = sky_url(&style) else { return out };
    let image = folder.join(url.trim_start_matches("/assets/"));
    if !fs::symlink_metadata(image).is_ok_and(|m| m.is_file() && m.len() > 0) {
        return out;
    }
    let mut out = out;
    out.insert_str(
        head + "<head>".len(),
        &format!(r#"<link rel="preload" as="image" href="{url}" fetchpriority="high">"#),
    );
    out
}

#[cfg(test)]
mod entry_tests {
    use super::*;
    const PAGE: &str = r#"<script src="/assets/phone-A_v2.js"></script><link href="/assets/phone-X-7.css">"#;

    #[test]
    fn only_cache_jpeg_and_png_when_both_name_and_signature_match() {
        let jpg = "/assets/night-sky-Az_-12X0.jpg";
        let png = "/assets/night-sky-Az_-12X0.png";
        assert_eq!(mime(Path::new(jpg)), "image/jpeg");
        assert!(cacheable_sky(jpg, b"\xff\xd8\xff\xe0"));
        assert!(cacheable_sky(png, b"\x89PNG\r\n\x1a\n"));
        assert!(!cacheable_sky(jpg, b"\x89PNG\r\n\x1a\n"));
        assert!(!cacheable_sky(png, b"\xff\xd8\xff"));
        assert!(!cacheable_sky("/assets/night-sky.jpg", b"\xff\xd8\xff"));
        assert!(!versioned_sky(&format!("{jpg}?v=2")));
        assert_eq!(sky_url(&format!("url({jpg}) url({png})")), None);
    }

    #[test]
    fn only_a_single_vite_image_path_qualifies() {
        let sky = "/assets/night-sky-Az_-12X0.png";
        assert!(versioned_sky(sky));
        for other in [
            "/assets/phone-Az_-12X0.js",
            "/assets/phone-Az_-12X0.css",
            "/assets/night-sky.png",
            "/assets/night-sky-abc.png",
            "/assets/night-sky-123456789.png",
            "/assets/night-sky-Az_-12X0.png?x",
            "/assets/night-sky-abcd/123.png",
            "/assets/night-sky-1234567\".png",
            "/assets/avatar-Az_-12X0.png",
            "/rose/night-sky-Az_-12X0.png",
        ] {
            assert!(!versioned_sky(other), "{other}");
        }
        let twice = format!("url(other.png) url({sky}) url( '{sky}' )");
        assert_eq!(sky_url(&twice), Some(sky));
        assert_eq!(sky_url(&format!("{twice} url(/assets/night-sky-12345678.png)")), None);
        assert_eq!(sky_url("url(/assets/night-sky.png)"), None);
    }

    #[test]
    fn preload_follows_the_manifest_even_when_the_css_alias_is_reused() {
        let root = env::temp_dir().join(format!(
            "rose-sky-{}-{}", std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        ));
        let assets = root.join("assets");
        fs::create_dir_all(&assets).unwrap();
        fs::write(root.join("phone.html"), PAGE).unwrap();
        fs::write(assets.join("phone-A_v2.js"), "script").unwrap();
        let original = format!("<head>{PAGE}</head>");
        let css = assets.join("phone-X-7.css");
        for hash in ["A1234567.png", "B7654321.png", "C1234567.jpg"] {
            let file = format!("night-sky-{hash}");
            let url = format!("/assets/{file}");
            fs::write(&css, format!(r#"url("{url}") url({url})"#)).unwrap();
            assert_eq!(swap_assets(&original, &root), original);
            fs::write(assets.join(file), "image").unwrap();
            let page = swap_assets(&original, &root);
            assert!(page.starts_with(r#"<head><link rel="preload" as="image""#));
            assert!(page.contains(&format!("href=\"{url}\"")));
            assert_eq!(page.matches("night-sky").count(), 1);
            assert_eq!(swap_assets(&page, &root), page);
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn reads_only_an_unambiguous_pair_of_local_entry_names() {
        assert_eq!(entry_pair(PAGE), Some(("A_v2.js","X-7.css")));
        for bad in [PAGE.repeat(2), PAGE.replace("A_v2", "../other"),
                    PAGE.replace("X-7", ""), PAGE.replace(".js", ".js?query")] {
            assert!(entry_pair(&bad).is_none());
        }
    }

    #[test]
    fn a_retained_release_cannot_win_and_partial_releases_do_not_mix() {
        let root = std::env::temp_dir().join(format!("rose-bootstrap-{}-{:?}", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir(&root).unwrap();
        let assets = root.join("assets");
        fs::create_dir(&assets).unwrap();
        let original = PAGE.replace("A_v2", "old").replace("X-7", "old");
        fs::write(root.join("phone.html"), PAGE).unwrap();
        for n in ["phone-z-old.js","phone-z-old.css","phone-A_v2.js"] {
            fs::write(assets.join(n), "asset").unwrap();
        }
        assert_eq!(swap_assets(&original,&root), original);
        fs::write(assets.join("phone-X-7.css"), "asset").unwrap();
        assert_eq!(swap_assets(&original,&root), PAGE);
        let absent = original.replace("href=", "alt=");
        assert_eq!(swap_assets(&absent,&root), absent);
        for n in ["phone-z-old.js","phone-z-old.css","phone-A_v2.js","phone-X-7.css"] {
            fs::remove_file(assets.join(n)).unwrap();
        }
        fs::remove_file(root.join("phone.html")).unwrap();
        fs::remove_dir(assets).unwrap();
        fs::remove_dir(root).unwrap();
    }
}

fn replace_attr(html: &str, start: &str, end: &str, with: &str) -> String {
    if let Some(i) = html.find(start) {
        if let Some(j) = html[i + start.len()..].find(end) {
            let stop = i + start.len() + j + end.len();
            return format!("{}{}{}", &html[..i], with, &html[stop..]);
        }
    }
    html.to_string()
}

fn http_get(host: &str, path: &str, token: &str) -> Option<Value> {
    let mut s = TcpStream::connect(host).ok()?;
    s.set_read_timeout(Some(Duration::from_secs(15))).ok()?;
    let req = format!("GET {} HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {}\r\nConnection: close\r\n\r\n", path, host, token);
    s.write_all(req.as_bytes()).ok()?;
    let mut buf = Vec::new();
    s.read_to_end(&mut buf).ok()?;
    let i = find(&buf, b"\r\n\r\n")?;
    let head = String::from_utf8_lossy(&buf[..i]).to_string();
    if !head.starts_with("HTTP/1.1 200") {
        return None;
    }
    let mut body = buf[i + 4..].to_vec();
    if head.to_ascii_lowercase().contains("transfer-encoding: chunked") {
        body = dechunk(&body);
    }
    serde_json::from_slice(&body).ok()
}

const MACHINES: [(&str, &str, &str); 4] = [
    ("nuc1", "Retarded Hermes", "100.87.220.115:19130"),
    ("nuc2", "Slave 2", "100.80.45.57:19130"),
    ("nuc3", "Slave 3", "100.89.53.37:19130"),
    ("nuc4", "Slave 4", "100.79.172.73:19130"),
];

fn fleet(cfg: &Cfg) -> Value {
    let mut machines = Vec::new();
    for (id, name, addr) in MACHINES {
        let snap = http_get(addr, "/v1/snapshot", &cfg.reader_token);
        match snap {
            Some(s) => {
                let mut sessions: Vec<Value> = Vec::new();
                let mut seen = std::collections::HashSet::new();
                for key in ["sessions", "fresh_sessions", "live_sessions"] {
                    if let Some(arr) = s.get(key).and_then(|v| v.as_array()) {
                        for x in arr {
                            let sid = x.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                            if sid.is_empty() || !seen.insert(sid) {
                                continue;
                            }
                            sessions.push(json!({
                                "id": x.get("id"), "source": x.get("source"), "title": x.get("title"),
                                "preview": x.get("preview"), "updated": x.get("updated"), "started_at": x.get("started_at"),
                                "children": x.get("children"), "messages": x.get("messages"),
                            }));
                        }
                    }
                }
                let mut tasks = Vec::new();
                if let Some(boards) = s.get("boards").and_then(|v| v.as_array()) {
                    for b in boards {
                        let bn = b.get("name").cloned().unwrap_or(Value::Null);
                        if let Some(ts) = b.get("tasks").and_then(|v| v.as_array()) {
                            for t in ts {
                                tasks.push(json!({
                                    "id": t.get("id"), "board": bn, "title": t.get("title"), "status": t.get("status"),
                                    "assignee": t.get("assignee"), "created_at": t.get("created_at"),
                                }));
                            }
                        }
                    }
                }
                let gw = s.get("gateway").cloned().unwrap_or(json!({}));
                machines.push(json!({
                    "id": id, "name": s.get("name").and_then(|v| v.as_str()).unwrap_or(name), "online": true,
                    "gateway": gw.get("state"), "active_agents": gw.get("active_agents"),
                    "sessions": sessions, "tasks": tasks,
                    "subagents": s.get("subagents"), "delegations": s.get("delegations"),
                }));
            }
            None => machines.push(json!({"id": id, "name": name, "online": false, "sessions": [], "tasks": []})),
        }
    }
    let at = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    json!({"at": at, "machines": machines})
}

fn query(path: &str) -> HashMap<String, String> {
    let mut m = HashMap::new();
    if let Some((_, q)) = path.split_once('?') {
        for kv in q.split('&') {
            if let Some((k, v)) = kv.split_once('=') {
                m.insert(k.to_string(), url_decode(v));
            }
        }
    }
    m
}

fn url_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn profile_dir(cfg: &Cfg, bot: &str) -> Option<PathBuf> {
    let bot = bot.split(':').next_back().unwrap_or(bot);
    if bot.is_empty() || !bot.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_') {
        return None;
    }
    let d = if bot == "default" { cfg.hermes_home.clone() } else { cfg.hermes_home.join("profiles").join(bot) };
    if d.is_dir() { Some(d) } else { None }
}


fn hermes_python() -> String {
    if let Ok(p) = env::var("ROSE_PYTHON") { if Path::new(&p).is_file() { return p; } }
    let python = r"C:\hermes\home\installs\4c11c00f874c8074\environments\5eac49ca00364fc084e3608744c9c097\venv\Scripts\python.exe";
    if Path::new(python).is_file() { python.to_string() } else { env::var("LOCALAPPDATA").map(|l| format!(r"{}\OMH-Stock-702\venv\Scripts\python.exe", l)).unwrap_or_default() }
}
fn stamp() -> String {
    let d = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    d.to_string()
}

fn backup(cfg: &Cfg, dir: &Path, bot: &str) -> std::io::Result<PathBuf> {
    let b = cfg.backup_dir.join(format!("{}-{}", bot.replace(':', "_"), stamp()));
    fs::create_dir_all(&b)?;
    let p = dir.join("profile.yaml");
    if p.is_file() {
        fs::copy(&p, b.join("profile.yaml"))?;
    }
    let assets = dir.join("assets");
    if assets.is_dir() {
        fs::create_dir_all(b.join("assets"))?;
        for e in fs::read_dir(&assets)?.flatten() {
            if e.path().is_file() {
                fs::copy(e.path(), b.join("assets").join(e.file_name()))?;
            }
        }
    }
    Ok(b)
}

fn b64_decode(s: &str) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut buf = 0u32;
    let mut bits = 0;
    for c in s.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' | b'\n' | b'\r' => continue,
            _ => return None,
        } as u32;
        buf = (buf << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
        }
    }
    Some(out)
}

// Never serve a private session ID. Locate it among the default bot's
// already-listed thread IDs and return only the index into that request.
fn shared_index(pin:&str, ids:&[String]) -> Option<usize> {
    let hex=pin.trim().strip_prefix("local-")?;
    if hex.len()!=64 || !hex.bytes().all(|b|b.is_ascii_hexdigit()) || ids.len()>128 {return None}
    let mut matches=ids.iter().enumerate().filter(|(_,id)|id.as_str()==pin.trim());
    let (index,_) = matches.next()?;
    matches.next().is_none().then_some(index)
}

#[test]
fn shared_index_never_guesses_or_returns_a_duplicate(){
    let pin=format!("local-{}", "a".repeat(64));
    let ids=vec!["other".into(),pin.clone()];
    assert_eq!(shared_index(&pin,&ids),Some(1));
    assert_eq!(shared_index(&pin,&ids[..1]),None);
    assert_eq!(shared_index("",&ids),None);
    assert_eq!(shared_index("other",&ids),None);
    assert_eq!(shared_index(&pin,&[pin.clone(),pin.clone()]),None);
}

fn rose_route(c: &mut TcpStream, method: &str, path: &str, h: &HashMap<String, String>, mut rest: Vec<u8>, cfg: &Cfg) -> std::io::Result<()> {
    let pure = path.split('?').next().unwrap_or("");
    match (method, pure) {
        ("POST", "/rose/shared-thread") => {
            if h.get("origin")!=Some(&cfg.live_origin) || h.get("content-type").map(String::as_str)!=Some("application/json") {
                return respond(c,403,"application/json",b"null");
            }
            let Some(len)=h.get("content-length").and_then(|s|s.parse::<usize>().ok()).filter(|len|(2..=16384).contains(len)) else {
                return respond(c,400,"application/json",b"null");
            };
            let received=rest.len().min(len);
            rest.resize(len,0);
            c.read_exact(&mut rest[received..])?;
            let ids:Vec<String>=serde_json::from_slice(&rest).unwrap_or_default();
            let selected=cfg.hermes_home.parent().and_then(|d|fs::read_to_string(d.join("main-thread.txt")).ok())
                .and_then(|pin|shared_index(&pin,&ids));
            respond(c,200,"application/json",json!(selected).to_string().as_bytes())
        }
        ("GET", "/rose/fleet") => {
            let v = fleet(cfg);
            respond(c, 200, "application/json", v.to_string().as_bytes())
        }
        ("GET", "/rose/session") => {
            let q = query(path);
            let m = q.get("machine").cloned().unwrap_or_default();
            let sid = q.get("id").cloned().unwrap_or_default();
            let Some((_, _, addr)) = MACHINES.iter().find(|(id, _, _)| *id == m) else {
                return respond(c, 404, "application/json", br#"{"error":"unknown machine"}"#);
            };
            if sid.is_empty() || !sid.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_') {
                return respond(c, 400, "application/json", br#"{"error":"bad session"}"#);
            }
            match http_get(addr, &format!("/v1/session/{}", sid), &cfg.reader_token) {
                Some(v) => respond(c, 200, "application/json", v.to_string().as_bytes()),
                None => respond(c, 404, "application/json", br#"{"error":"session unavailable"}"#),
            }
        }
        ("GET", "/rose/profile") => {
            let q = query(path);
            let bot = q.get("bot").cloned().unwrap_or_default();
            let Some(dir) = profile_dir(cfg, &bot) else {
                return respond(c, 404, "application/json", br#"{"error":"unknown profile"}"#);
            };
            let meta = fs::read_to_string(dir.join("profile.yaml")).unwrap_or_default();
            respond(c, 200, "application/json", json!({"bot": bot, "profile_yaml": meta}).to_string().as_bytes())
        }
        ("POST", "/rose/profile") => {
            // Only same-origin posts from the test page.
            if let Some(o) = h.get("origin") {
                let host = h.get("host").cloned().unwrap_or_default();
                if *o != format!("http://{}", host) {
                    return respond(c, 403, "application/json", br#"{"error":"origin"}"#);
                }
            }
            let len: usize = h.get("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
            if len > 4_000_000 {
                return respond(c, 400, "application/json", br#"{"error":"too large"}"#);
            }
            while rest.len() < len {
                let mut tmp = vec![0u8; 65536];
                let n = c.read(&mut tmp)?;
                if n == 0 {
                    break;
                }
                rest.extend_from_slice(&tmp[..n]);
            }
            let body: Value = serde_json::from_slice(&rest[..len.min(rest.len())]).unwrap_or(Value::Null);
            let bot = body.get("bot").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if bot.contains(':') {
                return respond(c, 400, "application/json", br#"{"error":"Profiles of bots on another machine are edited on that machine."}"#);
            }
            if body.get("soul").is_some() || body.get("model").is_some() || body.get("provider").is_some() {
                return respond(c, 400, "application/json", br#"{"error":"SOUL.md and the model cannot be changed here."}"#);
            }
            let Some(dir) = profile_dir(cfg, &bot) else {
                return respond(c, 404, "application/json", br#"{"error":"unknown profile"}"#);
            };
            let backup_path = match backup(cfg, &dir, &bot) {
                Ok(p) => p,
                Err(e) => return respond(c, 500, "application/json", json!({"error": format!("backup failed: {}", e)}).to_string().as_bytes()),
            };
            let mut applied = Vec::new();
            if let Some(name) = body.get("name").and_then(|v| v.as_str()) {
                let name = name.trim();
                if name.len() > 64 || name.contains('\n') {
                    return respond(c, 400, "application/json", br#"{"error":"Display name must be one line, at most 64 characters."}"#);
                }
                // Hermes' own presentation-only display name writer (profile.yaml display_name).
                let code = format!("import sys; from hermes_cli.profiles import set_profile_display_name; set_profile_display_name(sys.argv[1], sys.argv[2])");
                let py = Path::new(&cfg.hermes_exe).parent().map(|p| p.to_path_buf()).unwrap_or_default();
                let _ = py;
                let python = hermes_python();
                let st = Command::new(&python).args(["-c", &code, &bot, name]).env("HERMES_HOME", &cfg.hermes_home).output();
                match st {
                    Ok(o) if o.status.success() => applied.push("name"),
                    Ok(o) => return respond(c, 500, "application/json", json!({"error": format!("name not saved: {}", String::from_utf8_lossy(&o.stderr).chars().take(200).collect::<String>())}).to_string().as_bytes()),
                    Err(e) => return respond(c, 500, "application/json", json!({"error": format!("name not saved: {}", e)}).to_string().as_bytes()),
                }
            }
            if let Some(desc) = body.get("description").and_then(|v| v.as_str()) {
                let desc = desc.trim();
                if desc.len() > 500 {
                    return respond(c, 400, "application/json", br#"{"error":"Description is at most 500 characters."}"#);
                }
                let st = Command::new(&cfg.hermes_exe).args(["profile", "describe", &bot, "--text", desc]).env("HERMES_HOME", &cfg.hermes_home).output();
                match st {
                    Ok(o) if o.status.success() => applied.push("description"),
                    Ok(o) => return respond(c, 500, "application/json", json!({"error": format!("description not saved: {}", String::from_utf8_lossy(&o.stderr).chars().take(200).collect::<String>())}).to_string().as_bytes()),
                    Err(e) => return respond(c, 500, "application/json", json!({"error": format!("description not saved: {}", e)}).to_string().as_bytes()),
                }
            }
            if let Some(title) = body.get("title").and_then(|v| v.as_str()) {
                let title = title.trim();
                if title.len() > 64 || title.contains('\n') {
                    return respond(c, 400, "application/json", br#"{"error":"Title must be one line, at most 64 characters."}"#);
                }
                let code = "import sys, json\nfrom pathlib import Path\nfrom hermes_cli.profiles import _existing_profile_dir, _load_yaml_dict\nfrom utils import atomic_yaml_write\nbot, title = sys.argv[1], sys.argv[2]\nd = _existing_profile_dir(bot)[1]\np = d / 'profile.yaml'\nexisting = _load_yaml_dict(p) or {}\nui = existing.get('ui_meta') if isinstance(existing.get('ui_meta'), dict) else {}\nbots = ui.get('hermes-bots') if isinstance(ui.get('hermes-bots'), dict) else {}\nif title:\n    bots['title'] = title\nelse:\n    bots.pop('title', None)\nif bots:\n    ui['hermes-bots'] = bots\nelse:\n    ui.pop('hermes-bots', None)\nif ui:\n    existing['ui_meta'] = ui\nelse:\n    existing.pop('ui_meta', None)\natomic_yaml_write(p, existing, sort_keys=False)\n";
                let python = hermes_python();
                let st = Command::new(&python).args(["-c", code, &bot, title]).env("HERMES_HOME", &cfg.hermes_home).output();
                match st {
                    Ok(o) if o.status.success() => applied.push("title"),
                    Ok(o) => return respond(c, 500, "application/json", json!({"error": format!("title not saved: {}", String::from_utf8_lossy(&o.stderr).chars().take(200).collect::<String>())}).to_string().as_bytes()),
                    Err(e) => return respond(c, 500, "application/json", json!({"error": format!("title not saved: {}", e)}).to_string().as_bytes()),
                }
            }
            if let Some(av) = body.get("avatar") {
                if av.is_null() {
                    for ext in ["png", "jpg", "webp"] {
                        let p = dir.join("assets").join(format!("avatar.{}", ext));
                        if p.is_file() {
                            let _ = fs::rename(&p, backup_path.join(format!("avatar.{}.removed", ext)));
                        }
                    }
                    applied.push("avatar");
                } else if let Some(data) = av.as_str() {
                    let Some((meta, b64)) = data.split_once(',') else {
                        return respond(c, 400, "application/json", br#"{"error":"bad picture"}"#);
                    };
                    let ext = if meta.contains("png") { "png" } else if meta.contains("webp") { "webp" } else if meta.contains("jpeg") || meta.contains("jpg") { "jpg" } else { "" };
                    if ext.is_empty() {
                        return respond(c, 400, "application/json", br#"{"error":"Picture must be PNG, JPEG or WebP."}"#);
                    }
                    let Some(bytes) = b64_decode(b64) else {
                        return respond(c, 400, "application/json", br#"{"error":"bad picture"}"#);
                    };
                    if bytes.len() > 2_000_000 {
                        return respond(c, 400, "application/json", br#"{"error":"Picture is larger than 2 MB."}"#);
                    }
                    let assets = dir.join("assets");
                    fs::create_dir_all(&assets)?;
                    for e in ["png", "jpg", "webp"] {
                        let p = assets.join(format!("avatar.{}", e));
                        if e != ext && p.is_file() {
                            let _ = fs::rename(&p, backup_path.join(format!("avatar.{}.replaced", e)));
                        }
                    }
                    fs::write(assets.join(format!("avatar.{}", ext)), bytes)?;
                    applied.push("avatar");
                }
            }
            respond(c, 200, "application/json", json!({"ok": true, "applied": applied, "backup": backup_path.to_string_lossy()}).to_string().as_bytes())
        }
        _ => respond(c, 404, "application/json", br#"{"error":"not found"}"#),
    }
}
