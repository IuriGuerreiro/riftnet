use std::net::{IpAddr, Ipv6Addr, SocketAddr};

use axum::extract::{ConnectInfo, FromRequestParts};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderName};

use crate::app::AppState;
use crate::common::error::ApiError;

#[derive(Debug, Clone, Copy)]
pub struct ClientIp(pub IpAddr);

impl FromRequestParts<AppState> for ClientIp {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, ApiError> {
        let ConnectInfo(peer) = ConnectInfo::<SocketAddr>::from_request_parts(parts, state)
            .await
            .map_err(anyhow::Error::from)?;
        let header = state.client_ip_header.as_ref();
        Ok(Self(client_ip(&parts.headers, header, peer.ip())))
    }
}

// WARN: set the header only when a proxy we control always overwrites it, or anyone can fake their address.
fn client_ip(headers: &HeaderMap, header: Option<&HeaderName>, peer: IpAddr) -> IpAddr {
    let forwarded = header
        .and_then(|name| headers.get(name))
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse().ok());
    network(forwarded.unwrap_or(peer))
}

fn network(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
        IpAddr::V6(v6) => {
            let [a, b, c, d, ..] = v6.segments();
            Ipv6Addr::new(a, b, c, d, 0, 0, 0, 0).into()
        }
        v4 => v4,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: HeaderName = HeaderName::from_static("cf-connecting-ip");
    const PROXY: &str = "172.18.0.5";

    fn ip(value: &str, header: Option<&HeaderName>) -> String {
        let mut headers = HeaderMap::new();
        headers.insert(HEADER, value.parse().unwrap());
        client_ip(&headers, header, PROXY.parse().unwrap()).to_string()
    }

    #[test]
    fn visitors_behind_the_proxy_are_told_apart() {
        assert_eq!(ip("203.0.113.7", Some(&HEADER)), "203.0.113.7");
        assert_eq!(ip("203.0.113.8", Some(&HEADER)), "203.0.113.8");
    }

    #[test]
    fn the_header_is_ignored_unless_configured() {
        assert_eq!(ip("203.0.113.7", None), PROXY);
    }

    #[test]
    fn a_bad_header_falls_back_to_the_socket() {
        assert_eq!(ip("not an ip", Some(&HEADER)), PROXY);
    }

    #[test]
    fn one_ipv6_network_counts_as_one_visitor() {
        assert_eq!(ip("2001:db8:1:2:aaaa::1", Some(&HEADER)), "2001:db8:1:2::");
        assert_eq!(ip("2001:db8:1:2:bbbb::9", Some(&HEADER)), "2001:db8:1:2::");
        assert_eq!(ip("::ffff:203.0.113.7", Some(&HEADER)), "203.0.113.7");
    }
}
