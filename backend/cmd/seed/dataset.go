package main

type example struct {
	key, name, mode string
	names, missions []string
}

var examples = []example{
	{key: "individual", name: "Friday Coffee Crew", mode: "individual", names: []string{"Alex Morgan", "Sam Rivera", "Jamie Chen", "Robin Patel"}, missions: []string{"Get your target to offer a high-five.", "Have your target say pineapple.", "Ask your target to recommend a song."}},
	{key: "team", name: "Weekend Garden Party", mode: "team", names: []string{"Taylor Brooks", "Casey Andersson", "Jordan Lee", "Avery Silva"}, missions: []string{"Get your target to draw a smiley face.", "Have your target raise a toast.", "Convince your target to tell a joke."}},
}
