package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

func origin(raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Opaque != "" || (u.Path != "" && u.Path != "/") {
		return "", fmt.Errorf("use an http(s) origin without credentials, path, query or fragment")
	}
	u.Path = ""
	return strings.TrimSuffix(u.String(), "/"), nil
}

type apiClient struct {
	base string
	http *http.Client
}

func newClient(base string) *apiClient {
	return &apiClient{base: base, http: &http.Client{
		Timeout:       20 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

type apiFailure struct {
	status             int
	code, recoveryCode string
}

func (e *apiFailure) Error() string { return fmt.Sprintf("API returned HTTP %d", e.status) }

func statusIs(err error, status int) bool {
	e, ok := err.(*apiFailure)
	return ok && e.status == status
}

// API errors deliberately exclude response bodies, URLs and credentials.
func (c *apiClient) call(ctx context.Context, method, path, token string, body, out any) error {
	var input io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return fmt.Errorf("cannot encode seed request")
		}
		input = bytes.NewReader(encoded)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, input)
	if err != nil {
		return fmt.Errorf("cannot construct seed request")
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("API request did not finish; its outcome may be unknown")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var data struct{ Code, RecoveryCode string }
		_ = json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&data)
		return &apiFailure{status: resp.StatusCode, code: data.Code, recoveryCode: data.RecoveryCode}
	}
	if out == nil {
		_, _ = io.Copy(io.Discard, resp.Body)
		return nil
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(out); err != nil {
		return fmt.Errorf("API returned an unreadable result; its outcome may be unknown")
	}
	return nil
}

type admission struct {
	Token          string   `json:"token"`
	ManagementCode string   `json:"managementCode"`
	RecoveryCode   string   `json:"recoveryCode"`
	Game           gameView `json:"game"`
}

type gameView struct {
	ID, Name, InvitationCode, Status, Mode string
	Players                                []playerView
	Missions                               []missionView
	Teams                                  []teamView
	Me                                     *playerView
}
type playerView struct {
	ID, Name string
	JoinedAt *time.Time
	PhotoURL string `json:"photoUrl"`
}
type missionView struct {
	ID, Text string
	Enabled  bool
}
type teamView struct {
	ID, Name  string
	PlayerIDs []string `json:"playerIds"`
}
