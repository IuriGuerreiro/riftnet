use std::io::{BufRead, BufReader, ErrorKind, Write};
use std::net::{TcpListener, TcpStream};
use std::time::{Duration, Instant};

use tauri_plugin_opener::OpenerExt;

const WAIT: Duration = Duration::from_secs(300);
const DONE_PAGE: &str = "<!doctype html><meta charset=utf-8><title>Riftnet</title>\
<p style=\"font-family:system-ui;margin:3rem\">Done. You can close this tab and go back to Riftnet.</p>";

// WARN: binds 127.0.0.1 only; the api accepts no other host for desktop redirects (RFC 8252).
#[tauri::command]
pub async fn oauth_loopback(app: tauri::AppHandle, start_url: String) -> Result<String, String> {
    let mut url = tauri::Url::parse(&start_url).map_err(|e| e.to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("start_url must be http(s)".into());
    }
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    url.query_pairs_mut()
        .append_pair("redirect_uri", &format!("http://127.0.0.1:{port}/callback"));
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || wait_for_callback(&listener))
        .await
        .map_err(|e| e.to_string())?
}

fn wait_for_callback(listener: &TcpListener) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + WAIT;
    loop {
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(query) = handle(stream) {
                    return Ok(query);
                }
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => {
                if Instant::now() > deadline {
                    return Err("timed out waiting for the browser".into());
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
}

fn handle(mut stream: TcpStream) -> Option<String> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let mut line = String::new();
    BufReader::new(&stream).read_line(&mut line).ok()?;
    let target = line.split_whitespace().nth(1).unwrap_or("");
    let query = target.strip_prefix("/callback?").map(str::to_owned);
    let (status, body) = match query {
        Some(_) => ("200 OK", DONE_PAGE),
        None => ("404 Not Found", ""),
    };
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    query
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn returns_the_callback_query_and_ignores_other_paths() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = std::thread::spawn(move || {
            for path in ["/favicon.ico", "/callback?code=abc&x=1"] {
                let mut s = TcpStream::connect(addr).unwrap();
                write!(s, "GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
                let mut reply = String::new();
                BufReader::new(&s).read_line(&mut reply).unwrap();
                assert!(reply.starts_with("HTTP/1.1"));
            }
        });
        assert_eq!(wait_for_callback(&listener).unwrap(), "code=abc&x=1");
        client.join().unwrap();
    }
}
