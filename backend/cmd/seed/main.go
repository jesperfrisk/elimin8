// Command seed creates local examples only when explicitly invoked.
package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
)

type options struct {
	apiURL, webURL, manifest string
}

func run(ctx context.Context, args []string, out io.Writer) error {
	flags := flag.NewFlagSet("seed", flag.ContinueOnError)
	flags.SetOutput(out)
	var opt options
	flags.StringVar(&opt.apiURL, "api-url", "http://localhost:8080", "reachable development API origin")
	flags.StringVar(&opt.webURL, "web-url", "http://localhost:3000", "browser origin for printed links")
	flags.StringVar(&opt.manifest, "manifest", ".dev-seed.json", "private resumable manifest file")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("unexpected positional arguments; use --api-url, --web-url and --manifest")
	}
	api, err := origin(opt.apiURL)
	if err != nil {
		return fmt.Errorf("invalid --api-url: %w", err)
	}
	web, err := origin(opt.webURL)
	if err != nil {
		return fmt.Errorf("invalid --web-url: %w", err)
	}
	if opt.manifest == "" {
		return fmt.Errorf("--manifest must name a file")
	}
	path, err := filepath.Abs(opt.manifest)
	if err != nil {
		return fmt.Errorf("invalid manifest path")
	}
	unlock, err := lockManifest(path)
	if err != nil {
		return err
	}
	defer unlock()
	m, err := loadManifest(path, api)
	if err != nil {
		return err
	}
	s := seeder{api: newClient(api), manifest: m, path: path}
	if err := s.seed(ctx); err != nil {
		return fmt.Errorf("%w; manifest: %s", err, path)
	}
	fmt.Fprintf(out, "Development examples ready. Private credentials: %s\n", path)
	for _, data := range examples {
		record := m.Games[data.key]
		fmt.Fprintf(out, "%s\n  Organizer: %s/#/organizer/%s\n  Join: %s/#/join/%s\n  Board: %s/#/board/%s\n", data.name, web, record.ID, web, record.Invitation, web, record.ID)
	}
	return nil
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Stdout); err != nil {
		if err == flag.ErrHelp {
			return
		}
		fmt.Fprintln(os.Stderr, "seed:", err)
		os.Exit(1)
	}
}
