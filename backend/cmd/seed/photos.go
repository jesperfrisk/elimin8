package main

import (
	"bytes"
	"context"
	"fmt"
	"hash/fnv"
	"image"
	"image/color"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
)

// ensurePhotos gives every joined seed player a generated placeholder photo,
// because the server will not start a game while a joined player has none.
// Players who already have a photo are left alone, so re-runs change nothing.
func (s *seeder) ensurePhotos(ctx context.Context, g *seedGame, view gameView) error {
	for _, p := range view.Players {
		if p.JoinedAt == nil || p.PhotoURL != "" {
			continue
		}
		if !identifier(p.ID) {
			return fmt.Errorf("seed player has an unexpected identifier")
		}
		if err := s.api.putPhoto(ctx, gamePath(g)+"/players/"+p.ID+"/photo", g.Owner.Token, placeholderPhoto(p.Name)); err != nil {
			return fmt.Errorf("placeholder photo upload failed: %w", err)
		}
	}
	return nil
}

// placeholderPhoto is a small solid PNG whose colour is derived from the name.
func placeholderPhoto(name string) []byte {
	h := fnv.New32a()
	_, _ = h.Write([]byte(name))
	sum := h.Sum32()
	im := image.NewRGBA(image.Rect(0, 0, 64, 64))
	fill := color.RGBA{R: uint8(sum), G: uint8(sum >> 8), B: uint8(sum >> 16), A: 255}
	for y := 0; y < 64; y++ {
		for x := 0; x < 64; x++ {
			im.SetRGBA(x, y, fill)
		}
	}
	var out bytes.Buffer
	_ = png.Encode(&out, im)
	return out.Bytes()
}

func (c *apiClient) putPhoto(ctx context.Context, path, token string, data []byte) error {
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	header := textproto.MIMEHeader{}
	header.Set("Content-Disposition", `form-data; name="photo"; filename="seed.png"`)
	header.Set("Content-Type", "image/png")
	part, err := w.CreatePart(header)
	if err != nil {
		return err
	}
	_, _ = part.Write(data)
	if err = w.Close(); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, c.base+path, &body)
	if err != nil {
		return fmt.Errorf("cannot construct seed request")
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("API request did not finish; its outcome may be unknown")
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return &apiFailure{status: resp.StatusCode}
	}
	return nil
}
